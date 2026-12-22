// Pasting a spectrum, e.g. from Mnova, onto a compound, as Chem SI Assistant does it (its SPEC
// §13l.1, ui/spectrum_paste.py): one click picks the spectrum's type, guessed from the compound's
// peak reports; the spectrum is stored in the compound's spectra/ folder as "pasted 1H.svg"
// (".png", ".pdf"), with Mnova's own copy beside it ("pasted 1H.emf"), named on the item as
// "original" so it can be converted again later.
import { SPECTRUM_TYPE_LABELS, partText, reportNucleus } from './fields';
import { offPage, valuesOf } from './project';
/** The chooser's buttons ("¹H NMR", "HPLC/SFC"…), in SI Assistant's order. */
export const PASTE_TYPE_LABELS = {
    '1H': SPECTRUM_TYPE_LABELS['1H'], '13C': SPECTRUM_TYPE_LABELS['13C'], '19F': SPECTRUM_TYPE_LABELS['19F'],
    '31P': SPECTRUM_TYPE_LABELS['31P'], '11B': SPECTRUM_TYPE_LABELS['11B'], 'Other NMR': 'Other NMR',
    '2D NMR': '2D NMR', 'HPLC/SFC': 'HPLC/SFC', IR: 'IR', Other: 'Other',
};
const NAME_STEMS = {
    'Other NMR': 'pasted other NMR', '2D NMR': 'pasted 2D NMR', 'HPLC/SFC': 'pasted HPLC-SFC', IR: 'pasted IR', Other: 'pasted spectrum',
};
/** The name a pasted spectrum is stored under, before its extension ("pasted 1H"); never the compound's ID. */
export function pastedStem(type) {
    return NAME_STEMS[type] ?? `pasted ${type}`;
}
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/**
 * The type a pasted spectrum most likely is: the first of these without a spectrum of that type
 * yet: ¹H, then ¹³C, then ¹⁹F for a compound with fluorine (`fluorinated`, when its structure is
 * known), then ¹⁹F, ³¹P or ¹¹B with a peak report that has text (any report of them while no
 * report has text yet, as on a page just made or written by an import); else Other. Only a guess:
 * the chemist picks the type in the chooser.
 */
export function guessPastedType(c, fluorinated = false) {
    const v = valuesOf(c);
    // (no reports of an NMR field taken off the page on purpose)
    const reports = Array.isArray(v.nmr) && !offPage(c).has('nmr') ? v.nmr.filter(isObj) : [];
    const spectra = Array.isArray(v.spectra) ? v.spectra.filter(isObj) : [];
    const have = new Set(spectra.map((s) => partText(s.type)));
    const noneTyped = !reports.some((r) => partText(r.text).trim());
    for (const n of ['1H', '13C', '19F', '31P', '11B']) {
        if (have.has(n))
            continue;
        if (n === '1H' || n === '13C' || (n === '19F' && fluorinated))
            return n;
        if (reports.some((r) => reportNucleus(partText(r.nucleus)) === n && (noneTyped || partText(r.text).trim())))
            return n;
    }
    return 'Other';
}
/**
 * Whether a formula ("C8H9FO") has ¹⁹F: an F not followed by a small letter (Fe, Fr… aren't), as
 * found in nature (all ¹⁹F) or labeled [19F]; an [18F] label is another nucleus.
 */
export function hasFluorine(formula) {
    // (Hill formulas write a label in brackets: C6H5[18F])
    return /F(?![a-z])/.test(formula.replace(/\[(\d+)F\]/g, (_, mass) => (mass === '19' ? 'F' : '')));
}
/** What was kept, in one plain line (shown after the paste). */
export function keptLine(how) {
    return {
        svg: 'Kept as a vector drawing (SVG).',
        pdf: 'Kept Mnova’s PDF (a vector drawing).',
        picture: 'Kept the copied picture as it is.',
        'emf-picture': 'Mnova copied a picture inside its metafile; it was kept as a picture. For sharper spectra, choose “Enhanced Windows Metafile” in Mnova’s copy options and copy again.',
    }[how];
}
