// Reference styles as settings rather than code: each journal style is a set of choices (how
// authors are written, whether the title is printed, what is bold or italic, where the year
// goes…), so a style can be picked from a list and any of its details changed with a
// checkbox, as different journals and different people want. The presets follow the
// publishers' own author guidelines (cited on each).
// The presets, from each publisher's guide for authors (as of 2026). Where a guide could not be
// read directly, the style follows the publisher's citation style file used by Zotero and
// Mendeley (citation-style-language/styles), and the source says so.
const ACS = {
    cite: 'super', ranges: true, label: '(n)', familyFirst: true, authorSep: '; ', lastAuthor: 'none', etAlOver: 0, etAlShow: 10,
    initials: 'G. R.', afterAuthors: '. ', title: true, titleQuotes: false, afterTitle: '. ', journalItalic: true, yearAt: 'journal', yearBold: true,
    journalComma: false, volume: 'italic', issue: false, firstPageOnly: false, articleNumber: true, doi: 'no-pages', doiForm: 'DOI: ', doiSep: '. ',
    thesisWord: 'Ph.D. Thesis', thesisYearBrackets: false,
};
const WILEY = {
    ...ACS, cite: 'super-square', label: '[n]', familyFirst: false, authorSep: ', ', afterAuthors: ', ', title: false,
    doiForm: 'DOI ', doiSep: ', ', thesisWord: 'PhD thesis', thesisYearBrackets: true,
};
const RSC = {
    ...WILEY, cite: 'super', label: 'n', lastAuthor: 'and', yearBold: false, journalComma: true, volume: 'bold', doiForm: 'DOI: ',
    thesisYearBrackets: false,
};
const CHEM_EUROPE = { ...WILEY, title: true, titleQuotes: true, afterTitle: ', ' };
const ELSEVIER = {
    ...WILEY, cite: 'square', label: '[n]', initials: 'G.R.', title: true, afterTitle: ', ', yearAt: 'volume', yearBold: false,
    volume: 'plain', doi: 'always', doiForm: 'https://doi.org/', doiSep: '. ', thesisYearBrackets: false,
};
const NATURE = {
    ...ACS, label: 'n.', authorSep: ', ', lastAuthor: '&', etAlOver: 5, etAlShow: 1, yearAt: 'end', yearBold: false, volume: 'bold',
    doi: 'never', doiForm: 'https://doi.org/', thesisWord: 'PhD thesis',
};
const SCIENCE = {
    ...WILEY, cite: 'round', label: 'n.', title: true, yearAt: 'end', yearBold: false, volume: 'bold', doi: 'no-pages',
    doiForm: 'https://doi.org/', thesisYearBrackets: false,
};
const THIEME = { ...ACS, title: false, firstPageOnly: true };
const BEILSTEIN = { ...ACS, cite: 'square', label: 'n.', title: false, doi: 'always', doiForm: 'doi:' };
const MDPI = { ...ACS, cite: 'square', label: 'n.', initials: 'G.R.', etAlOver: 10, etAlShow: 10, doi: 'always', doiForm: 'https://doi.org/', doiSep: ', ' };
/** The styles offered, by id. ACS, Angewandte and RSC keep the ids documents already use. */
export const CITE_PRESETS = {
    acs: { name: 'ACS', journals: 'J. Am. Chem. Soc., J. Org. Chem., Org. Lett., Chem. Rev.', source: 'the ACS Style Quick Guide (pubs.acs.org/doi/10.1021/acsguide.40303)', format: ACS },
    rsc: { name: 'RSC', journals: 'Chem. Sci., Chem. Commun., Org. Biomol. Chem., Dalton Trans.', source: 'the Royal Society of Chemistry\'s journal author guidelines', format: RSC },
    angewandte: { name: 'Wiley-VCH (Angewandte)', journals: 'Angew. Chem., Chem. Eur. J., ChemCatChem', source: 'Angewandte Chemie\'s Notice to Authors as printed up to 2025 (Wiley\'s own page could not be read when this was written; compare with a recent issue)', format: WILEY },
    chemeurope: { name: 'Chemistry Europe', journals: 'Eur. J. Org. Chem., ChemBioChem, ChemMedChem', source: 'the Wiley-VCH style with titles in quotes, as Chemistry Europe journals print them (compare with a recent issue)', format: CHEM_EUROPE },
    elsevier: { name: 'Elsevier', journals: 'Tetrahedron, J. Organomet. Chem., Bioorg. Med. Chem.', source: 'Elsevier\'s numbered reference style (its Guide for Authors could not be read when this was written; compare with a recent issue)', format: ELSEVIER },
    nature: { name: 'Nature', journals: 'Nature, Nat. Chem., Nat. Synth., Nat. Commun.', source: 'Nature\'s formatting guide (nature.com/nature/for-authors/formatting-guide)', format: NATURE },
    science: { name: 'Science', journals: 'Science, Sci. Adv.', source: 'Science\'s instructions for preparing a manuscript (science.org)', format: SCIENCE },
    thieme: { name: 'Thieme', journals: 'Synthesis, Synlett, Synfacts', source: 'Thieme\'s Synlett instructions for authors (2024)', format: THIEME },
    beilstein: { name: 'Beilstein', journals: 'Beilstein J. Org. Chem.', source: 'the Beilstein Journal of Organic Chemistry\'s author instructions', format: BEILSTEIN },
    mdpi: { name: 'MDPI', journals: 'Molecules, Catalysts, Int. J. Mol. Sci.', source: 'MDPI\'s instructions for authors and references guide (v9)', format: MDPI },
};
export const DEFAULT_STYLE = 'acs';
/** A style id that is one of the presets (its own key: not 'constructor' or 'toString' from a damaged file). */
export const knownStyle = (style) => !!style && Object.hasOwn(CITE_PRESETS, style);
/** The person's own style for documents that haven't chosen one (settings.json: citeStyle, citeOptions). */
let preferred = { style: DEFAULT_STYLE, options: {} };
export function setPreferredStyle(style, options = {}) {
    preferred = { style: knownStyle(style) ? style : DEFAULT_STYLE, options: cleanOptions(options) };
}
export const preferredStyle = () => preferred;
/** The format a document uses: its preset with any options changed on top. A document without a style uses the person's own. */
export function citeFormat(style, options) {
    const known = knownStyle(style);
    const base = CITE_PRESETS[known ? style : preferred.style].format;
    const opts = options ?? (known ? undefined : preferred.options);
    return opts ? { ...base, ...cleanOptions(opts) } : base;
}
const CHOICES = {
    cite: ['super', 'super-square', 'square', 'round'], ranges: 'boolean', label: ['(n)', '[n]', 'n.', 'n'], familyFirst: 'boolean',
    authorSep: ['; ', ', '], lastAuthor: ['none', 'and', '&'], etAlOver: 'count', etAlShow: 'count', initials: ['G. R.', 'G.R.', 'GR'],
    afterAuthors: ['. ', ', '], title: 'boolean', titleQuotes: 'boolean', afterTitle: ['. ', ', '], doiSep: ['. ', ', '], journalItalic: 'boolean', yearAt: ['journal', 'volume', 'end'],
    yearBold: 'boolean', journalComma: 'boolean', volume: ['italic', 'bold', 'plain'], issue: 'boolean', firstPageOnly: 'boolean', articleNumber: 'boolean',
    doi: ['always', 'no-pages', 'never'], doiForm: ['DOI: ', 'DOI ', 'doi:', 'https://doi.org/'], thesisWord: ['Ph.D. Thesis', 'PhD thesis'],
    thesisYearBrackets: 'boolean',
};
/** Only options that make sense (from a file that may be damaged or from another version). */
export function cleanOptions(o) {
    const out = {};
    if (!o || typeof o !== 'object')
        return out;
    for (const [k, v] of Object.entries(o)) {
        if (!Object.hasOwn(CHOICES, k))
            continue;
        const c = CHOICES[k];
        if (c === 'boolean' ? typeof v === 'boolean' : c === 'count' ? Number.isInteger(v) && v >= 0 && v <= 100 : c.includes(v))
            out[k] = v;
    }
    return out;
}
/** The options that differ from the preset (what a document keeps). */
export function changedOptions(style, f) {
    const base = citeFormat(style);
    const out = {};
    for (const k of Object.keys(CHOICES))
        if (f[k] !== base[k])
            out[k] = f[k];
    return out;
}
