// The spectrometer frequency in a report: one reader for Check NMR Data, the SI Project checks and
// the spectrum captions, so they spell it the same way.
//
// MHz is written MHz, MHZ, mhz or Mhz; "mHz" is millihertz (a thousandth of a hertz, SI prefix m), which no
// NMR report means, so it is left alone. The literals below spell this out as `(?!mHz)[Mm][Hh][Zz]`
// (no ignore-case flag, which would make the lookahead refuse every spelling); other files write the same
// token in their own literals, since a pattern is never built from text (docs/developers.md).
/** A frequency with its unit, after no digit or point: "400 MHz", "125.75 MHz", "125,75 MHZ", "(CDCl3,400 MHz)". [1] before it, [2] the number as written. */
export const FREQUENCY = /(^|[^\d.])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz](?![a-z])/;
/**
 * The number written just before a comma at `comma`, or null when none is: no digit before it, or digits that end
 * a name ("CDCl3,400 MHz", "DMSO-d6,400 MHz"), whose comma is a separator. Walks back over the digits and points only.
 */
function numberBefore(text, comma) {
    let j = comma - 1;
    while (j >= 0 && /[\d.]/.test(text[j]))
        j--;
    if (j === comma - 1 || /[A-Za-z]/.test(text[j] ?? ''))
        return null;
    return text.slice(j + 1, comma);
}
/** The highest frequency a group of thousands is read whole up to: commercial high-resolution NMR spectrometers reach
 *  1.2 GHz (Bruker, press release on the first 1.2 GHz high-resolution NMR installation, 2020), so "1,200 MHz" is
 *  1200 MHz and "1,400 MHz" is not a frequency of that group. */
const MAX_WHOLE_MHZ = 1300;
/**
 * A frequency `f` written after a comma, as a number with a point: after a name or with no number before the comma,
 * `f` itself (its comma a decimal comma, "CDCl3,400,13 MHz" is 400.13); after a lone 1, the thousands group whole
 * when it makes no more than MAX_WHOLE_MHZ, "1,000 MHz" or "1,200 MHz" (`whole`: true), unless that 1 ends a list or a
 * ratio ("170,1,125 MHz", "9:1,400 MHz"); after any other number, a shift,
 * "128.45,100 MHz", what follows the comma up to any other. Outside review of PR #1244.
 */
function afterComma(text, comma, f) {
    const lead = numberBefore(text, comma);
    if (lead === null)
        return { value: f.replace(',', '.'), lead: '', whole: false };
    const g = /^(\d{3})(?:[.,](\d+))?$/.exec(f);
    if (lead === '1' && g) {
        const value = lead + g[1] + (g[2] ? `.${g[2]}` : '');
        const at = comma - lead.length, before = text[at - 1] ?? '', dashed = /[-\u2010-\u2015\u2212]/.test(before) && /\d/.test(text[at - 2] ?? '');
        if (Number(value) <= MAX_WHOLE_MHZ && !/[,.:;]/.test(before) && !dashed)
            return { value, lead, whole: true };
    }
    return { value: f.split(',')[0], lead, whole: false };
}
/** The first frequency a report gives, as digits with a decimal point ("400", "125.75"), or null. */
export function frequencyWritten(text) {
    const m = FREQUENCY.exec(text);
    if (!m)
        return null;
    return m[1] === ',' ? afterComma(text, m.index, m[2]).value : m[2].replace(',', '.');
}
/** The text with a bracket that holds a frequency, "(400 MHz, CDCl3)", taken out (one level of brackets inside it, as the header is read). */
export const withoutFrequencyBrackets = (text) => text.replace(/\((?:[^()]|\([^()]*\))*\)/g, (g) => (/(?!mHz)[Mm][Hh][Zz](?![a-z])/.test(g) ? '' : g));
/** Every frequency outside brackets ("13C NMR, 100.6 MHz, 170.5"), each handed to `found` as a number, and its place left as a space. */
export function withoutFrequencies(text, found) {
    // (each that FREQUENCY reads: after a comma that follows a name, "CDCl3,100.6 MHz", with a letter straight after
    // the unit, "100.6 MHzCDCl3", and a thousands group whole, "1,000 MHz", so none is left among the shifts; outside
    // review of PR #1244. One after a comma that follows a shift, "128.45,100 MHz", is read as frequencyWritten reads it:
    // what follows the comma)
    const re = /(^|[^\d.])(\d{2,4}(?:[.,]\d+)?)\s*(?!mHz)[Mm][Hh][Zz](?![a-z])/g;
    let out = '', from = 0;
    for (let m; (m = re.exec(text));) {
        let start = m.index + m[1].length, value = m[2].replace(',', '.');
        if (m[1] === ',') {
            const c = afterComma(text, m.index, m[2]);
            if (c.whole)
                start = Math.max(from, m.index - c.lead.length);
            value = c.value;
        }
        found?.(Number(value));
        out += `${text.slice(from, start)} `;
        from = m.index + m[0].length;
    }
    return out + text.slice(from);
}
/** A decimal that is a shift, not a temperature, concentration, amount, time or frequency ("7.26", not "25.0 °C" or "0.1 M"). */
export const SHIFT_DECIMAL = /\d+\.\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;
/** The start of a peak's details in brackets (after its "("): a count with its letter, a multiplicity or a J, "1H", "s, 3H", "br d", "J = 8". */
export const PEAK_DETAILS_START = /^\s{0,3}(?:\d{1,3}\s{0,3}[A-Z](?![a-z])|(?:br\.?\s{0,3}|app\.?\s{0,3})?[sdtqpmh]{1,6}(?![A-Za-z])|J(?![A-Za-z]))/;
/** Where a heading ends: a δ, or a decimal that is no frequency, temperature, concentration, amount or time. */
const HEADING_END = /δ|\d[.,]\d+(?!\d)(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))/;
/**
 * The text with a note on which compound a report is of, "of 3 (major isomer)", "for compound 3 (major)", taken out,
 * where it stands before the first δ or decimal shift (a note of letters in its brackets only, so a peak's details
 * are never one), its place left as a space: the number in it is no shift. Every part is bounded, so a long text is
 * read in one pass. One reader for Check NMR Data and the SI Project checks. Outside review of PR #1244.
 */
export function withoutHeadingNote(text) {
    // (a decimal that is no shift, a temperature, concentration, amount or time, "25.0 °C", "0.1 M", is no end of it either)
    const end = text.search(HEADING_END);
    const head = end < 0 ? text : text.slice(0, end);
    // (its note is letters, "(major isomer)", or anything that is no peak's details: "(R = 4-MeOC6H4)", "(CDCl3)", "(2 rotamers)", "(major
    // isomer, 60%)"; not "7 (s, 1H)", a peak of a list with no δ)
    return head.replace(/\b(?:of|for)\s{1,3}(?:(?:compound|product|spectrum|sample|isomer|mixture)\s{1,3}){0,2}[A-Za-z]{0,2}\d{1,3}[a-z]?\s{0,3}\(([^()]{1,60})\)/gi, (g, note) => (/^[A-Za-z][A-Za-z ,;+/=-]*$/.test(note) || !PEAK_DETAILS_START.test(note) ? ' ' : g)) + (end < 0 ? '' : text.slice(end));
}
/** A report's header, "(400 MHz, CDCl3)" or "(CDCl3, 400MHz)", with one level of brackets inside it ("(400 MHz, (CD3)2SO)"): [1] the text before the frequency, [2] the frequency as written, [3] the text after it. One reader for Check NMR Data and the SI Project checks.
 *  (the text before the frequency ends in no digit or point, so "(12345 MHz)" is no 2345 MHz header) */
export const HEADER = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/;
// (the same, to find every header in one pass: written out as a literal, never built from text)
const HEADER_ALL = /\(((?:(?:[^()]|\([^()]{0,300}\)){0,300}?(?:[^()\d.]|\([^()]{0,300}\)))??)(\d{2,4}(?:[.,]\d{1,6})?)\s{0,3}(?!mHz)[Mm][Hh][Zz](?![a-z])((?:[^()]|\([^()]{0,300}\)){0,300})\)/g;
/** A shift-like token, which ends the preamble of a report where no δ or colon does, read where it starts (sticky):
 *  a decimal number that is no frequency, coupling, temperature, concentration, amount or time ("7.26", "170,5", not
 *  "400.1 MHz", "25.0 °C", "0.1 M"), or a whole number with a peak's details in brackets after it ("2 (s, 3H)", "128
 *  (2C)", "7 (d, J = 8 Hz)"; not a compound's number, "3 (major isomer)", and never a bracket that holds a frequency,
 *  "3 (400 MHz, CDCl3)"; nor a name's locants, "1,2-dioxane", "1,2,3-trichloropropane", primed or long ones too, "2,2'-bipyridine",
 *  "1,4,7,10,13,16-hexaoxacyclooctadecane"; outside review of PR #1315). Every gap is bounded. */
const SHIFT_TOKEN = /[-−]?(?:\d{1,5}[.,]\d{1,6}(?!\d)(?![\d,'′]{0,40}[-‐][A-Za-z])(?!\s{0,3}-?\s{0,3}(?:[Mm]?[Hh][Zz]|°|K(?![A-Za-z])|m?M(?![A-Za-z])|m?g(?![A-Za-z])|mL(?![A-Za-z])|%|h(?![A-Za-z])|min(?![A-Za-z])))|\d{1,5}(?=\s{0,3}\(\s{0,3}(?!\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])(?:\d{1,3}\s{0,3}[A-Z](?![a-z])|(?:br\.?\s{0,3}|app\.?\s{0,3})?[sdtqpmh]{1,6}(?![A-Za-z])|J(?![A-Za-z]))))/y;
/** A frequency at the place (sticky): "400 MHz", "100,6 MHz". */
const FREQUENCY_AT = /\d{1,5}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/y;
/** Two bare numbers with a comma or semicolon between: the start of a peak list with no δ, "170, 128, 21"; not a name's locants, "1,2-dioxane", "2,2,2-trifluoroethanol", "2,2'-bipyridine". */
const BARE_RUN = /\d{1,5}\s{0,3}[,;]\s{0,3}[-−]?\d{1,5}(?![\d.])(?!\s{0,3}[Mm][Hh][Zz])(?![\d,'′]{0,40}[-‐][A-Za-z])/y;
/** A bracket that holds one decimal only, a shift written as a label's detail, "C1 (170.5)". */
const BRACKETED_DECIMAL = /\(\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}\s{0,3}\)/y;
/** A whole number with a bracket after it that holds no frequency: "170 (C=O)", "7 (ArH)", or a compound's number, "3 (major isomer)". */
const WEAK_TOKEN = /\d{1,5}\s{0,3}\((?!\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}[Mm][Hh][Zz])/y;
/** The end of a sentence: a full stop with a capital letter, a bracket or the end of the text after it. */
const SENTENCE_END = /\.(?:\s{1,3}[A-Z[]|\s{0,3}$)/y;
/** A short word whose full stop ends no sentence: "cf. Lit.", "approx. 5", "Fig. S3" (read on the few characters before
 *  the stop), or a reference word, "ref. TMS", "int. std." (REFERENCE_WORDS). */
const ABBREVIATION = /(?:^|[^A-Za-z])(?:refs|cf|lit|ca|approx|vs|e\.g|i\.e|fig|figs|no|nos|resp|al|temp|conc|soln|sat|aq|equiv|calcd|obsd)$/i;
/** The words that make what follows them in a part of a header a reference, a lock or a standard, not the sample's
 *  solvent: "ref. TMS", "external reference CDCl3", "int. std. C6D6", "locked on CDCl3", "CDCl3 capillary". One list for
 *  the preamble's full stops (ABBREVIATION), the solvent readers (known-peaks.ts) and the SI Project's written solvent. */
const REFERENCE_WORDS = new Set(['ref', 'reference', 'references', 'referenced', 'referencing', 'internal', 'external', 'int', 'ext', 'std', 'standard', 'lock', 'locked', 'capillary']);
/** The words that name a reference kept outside the sample, in a capillary, by its lock or as an external reference: what
 *  follows them is never the sample's solvent, even in a report's later text ("external reference (TMS, CDCl3)", "CDCl3
 *  capillary", "locked on CDCl3"); after "internal standard" or "referenced to" it may be ("TMS as internal standard in
 *  CDCl3", "referenced to TMS in CDCl3"). */
const OUTSIDE_REFERENCE_WORDS = new Set(['external', 'ext', 'lock', 'locked', 'capillary']);
/** The words that link a reference's solvent to "capillary" a few words after it: "CDCl3 in capillary", "CDCl3 in a
 *  flame-sealed capillary", "CDCl3 inside an NMR capillary", "C6D6 as capillary". */
const CAPILLARY_LINK = new Set(['in', 'as', 'inside', 'within']);
/** A reference compound or solvent named without digits, as the word before "capillary" (with its opening bracket),
 *  any case: "TMS", "(TMS", "Tms", "DSS", "TSP", "TMSP", "HMDSO", "HMDS", "TMSS", "tetramethylsilane",
 *  "hexamethyldisiloxane", "ferrocene", or a solvent, "DMSO", "THF", "benzene", "DCM", "EtOH": the capillary holds it,
 *  so the walk back stops there ("acetone-d6 with HMDSO capillary", "acetone-d6 in a THF capillary" leave acetone-d6). A list, never any
 *  word in capitals: a capillary's material or make, "PTFE", "FEP", "Wilmad", is walked over (outside review of PR
 *  #1290). */
const REFERENCE_COMPOUND = /^[([]?(?:TMS|DSS|TSP|TMSP|HMDSO|HMDS|TMSS|tetramethylsilane|hexamethyldisiloxane|hexamethyldisilane|ferrocene|DMSO|THF|DMF|acetone|chloroform|benzene|toluene|methanol|MeOH|ethanol|EtOH|acetonitrile|MeCN|dioxane|pyridine|water|DCM|dichloromethane|EtOAc)$/i;
/** A reference compound only, never a solvent (of REFERENCE_COMPOUND), with its deuteration or not: what is written
 *  before "ref." in "(TMS ref.)" or "(TSP-d4 ref.)" (outside review of PR #1315). */
const REFERENCE_STANDARD = /^[([]?(?:TMS|DSS|TSP|TMSP|HMDSO|HMDS|TMSS|tetramethylsilane|hexamethyldisiloxane|hexamethyldisilane|ferrocene)(?:-d\d{1,2})?$/i;
/** Where a part of a header turns to a reference (REFERENCE_WORDS, or only OUTSIDE_REFERENCE_WORDS with `outside`): the
 *  place of the first such word, or, for "capillary", of the solvent before it ("CDCl3 capillary", "CDCl3 (capillary)",
 *  "CDCl3 / capillary"): the word before it, or, when a linking word stands in the few words before it, the word before
 *  that ("CDCl3 in a sealed capillary", CAPILLARY_LINK), but never past a formula with digits ("acetone with CDCl3
 *  capillary" is cut at CDCl3); -1 when none. Spaces, brackets and signs between the words are passed over, so the cut is
 *  never after the solvent. The text before "capillary" is walked back at most six words, so a long run of letters and
 *  digits is read in linear time (outside review of PR #1282). */
export function referenceAt(part, outside = false) {
    const words = outside ? OUTSIDE_REFERENCE_WORDS : REFERENCE_WORDS;
    for (const w of part.matchAll(/[A-Za-z]+/g)) {
        const word = w[0].toLowerCase();
        if (!words.has(word))
            continue;
        if (word !== 'capillary')
            return w.index;
        // (the words before it, nearest first, up to six)
        const before = [];
        let at = w.index;
        // bounded: at most six words, each a step back that is never empty (else the walk stops)
        while (before.length < 6) {
            let end = at;
            while (end > 0 && /[\s(\[/:=]/.test(part[end - 1]))
                end--;
            let start = end;
            while (start > 0 && /[\w\[\]()-]/.test(part[start - 1]))
                start--;
            if (start === end)
                break;
            before.push({ start, word: part.slice(start, end) });
            at = start;
        }
        if (!before.length)
            return w.index;
        for (let k = 0; k < before.length; k++) {
            // (a formula with digits is the reference's solvent itself: "CDCl3 sealed capillary"; a reference compound named
            // without digits is the capillary's too, and the walk stops there: "CDCl3 with TMS capillary", "DMSO-d6 (TMS
            // capillary)" leave the sample's solvent; outside review of PR #1290)
            if (/\d/.test(before[k].word) || REFERENCE_COMPOUND.test(before[k].word))
                return before[k].start;
            if (CAPILLARY_LINK.has(before[k].word.toLowerCase()))
                return (before[k + 1] ?? before[k]).start;
            // ("with" or "using" joins the capillary to the sample: what is before it is the sample's, "water with a PTFE
            // capillary of D2O"; outside review of PR #1315)
            if (k > 0 && /^(?:with|using)$/i.test(before[k].word))
                return before[k].start;
        }
        return before[0].start;
    }
    return -1;
}
/** A part of a header up to where it turns to a reference: "CHCl3 + D2O ref. TMS" → "CHCl3 + D2O", "external reference
 *  CDCl3" → "" (`outside`: only at a reference kept outside the sample, referenceAt). The spaces, brackets, signs and
 *  linking or filler words left before the cut are trimmed by a walk back ("CDCl3 in a" → "CDCl3"), so a long run of them
 *  is read in linear time (outside review of PR #1282).
 *  A cut inside brackets the part opens keeps what each bracket holds before the reference, part by part, and closes it
 *  again: "sample (CDCl3, TMS ref.)" → "sample (CDCl3)", "sample (CHCl3 ref. TMS)" → "sample (CHCl3)"; a bracket left
 *  holding nothing, or only the reference compound, goes: "acetone-d6 (TMS ref.)" → "acetone-d6"; a bracket around the
 *  whole part goes, at any depth: "((CDCl3 ref. TMS))" → "CDCl3", "(acetone-d6 (TMS ref.))" → "acetone-d6" (outside
 *  review of PR #1290). In one pass over the part and one over its open brackets. */
export function withoutReference(part, outside = false) {
    const at = referenceAt(part, outside);
    if (at < 0)
        return part;
    // (the brackets still open at the cut, outermost first, and, for the text at each depth, where its last part starts:
    // after its last comma or semicolon at that depth)
    const opens = [];
    const partStart = [0];
    for (let i = 0; i < at; i++) {
        const ch = part[i];
        if (OPENS(ch)) {
            opens.push(i);
            partStart.push(i + 1);
        }
        else if (CLOSES(ch)) {
            if (opens.length) {
                opens.pop();
                partStart.pop();
            }
        }
        else if (ch === ',' || ch === ';')
            partStart[partStart.length - 1] = i + 1;
    }
    // (depth k is the text from the start of the part or after bracket k − 1, to bracket k or the cut: the parts before its
    // last part, and its last part, which runs on into bracket k)
    const depth = opens.length;
    const from = (k) => (k === 0 ? 0 : opens[k - 1] + 1);
    const to = (k) => (k === depth ? at : opens[k]);
    const blank = (lo, hi) => { for (let i = lo; i < hi; i++)
        if (!/\s/.test(part[i]))
            return false; return true; };
    // (the last part at the cut's own depth, as kept: up to the cut, trimmed, and none when it is only the reference
    // compound, "TMS" of "(TMS ref.)")
    const lastKept = (k) => {
        const end = trimmedEnd(part, partStart[k], to(k));
        return REFERENCE_STANDARD.test(part.slice(partStart[k], end).trim()) ? partStart[k] : end;
    };
    // (from the innermost depth out: whether what a depth keeps is empty, and so how its bracket is written)
    const keeps = new Array(depth + 1).fill(false);
    const mode = new Array(depth + 1).fill('plain');
    for (let k = depth; k >= 0; k--) {
        const inner = k < depth && keeps[k + 1];
        let last;
        // (unwrapped only when the bracket is all of its depth's text, never one after a comma, "CDCl3, [0.03% TMS ref.]";
        // outside review of PR #1315)
        if (k < depth && blank(from(k), to(k))) {
            mode[k] = 'unwrap';
            last = inner;
        }
        else if (inner) {
            mode[k] = 'wrap';
            last = true;
        }
        else {
            mode[k] = 'plain';
            last = lastKept(k) > partStart[k];
        }
        keeps[k] = last || !blank(from(k), partStart[k]);
    }
    // (then written from the outermost depth in, with the closing brackets after)
    let out = '', close = '';
    for (let k = 0; k <= depth; k++) {
        const last = mode[k] === 'plain' ? lastKept(k) > partStart[k] : k < depth && keeps[k + 1];
        if (!last) {
            out += part.slice(from(k), trimmedEnd(part, from(k), partStart[k]));
            break;
        }
        out += part.slice(from(k), partStart[k]);
        if (mode[k] === 'plain') {
            out += part.slice(partStart[k], lastKept(k));
            break;
        }
        if (mode[k] === 'wrap') {
            out += part.slice(partStart[k], opens[k] + 1);
            close = (part[opens[k]] === '[' ? ']' : ')') + close;
        }
    }
    // (a whole-part bracket's spaces after its "(" taken off the front)
    let lo = 0;
    while (lo < out.length && /\s/.test(out[lo]))
        lo++;
    return out.slice(lo) + close;
}
/** Where a stretch of a part ends once the spaces, brackets, signs and linking or filler words at its end are taken off:
 *  "acetone with" → "acetone", "CDCl3 in a sealed" → "CDCl3", "CHCl3 + " → "CHCl3"; and a compound named as the
 *  reference with "as" before the cut, "C6D5CD3 as" (of "C6D5CD3 as internal standard"), with it: every word of its name
 *  and its bracket, "dimethyl sulfone as", "C6D6 (0.05%) as", back to a sign, "CDCl3+TMS as", or a linking word,
 *  "CDCl3 with TMS as" (outside review of PR #1315). Never before `lo`. Each step takes off one word, bracket or run of
 *  signs, so the walk is linear (outside review of PR #1290). */
function trimmedEnd(part, lo, end) {
    // bounded: each turn takes a word off the end, so at most one turn for every few characters of the stretch
    for (;;) {
        while (end > lo && /[\s(\[,;:+&/]/.test(part[end - 1]))
            end--;
        const link = /(?:^|[^A-Za-z-])(with|in|using|and|a|an|the|as|inside|within|containing|sealed|flame-sealed|coaxial|insert)$/i.exec(part.slice(Math.max(lo, end - 14), end));
        if (!link)
            break;
        end -= link[1].length;
        if (link[1].toLowerCase() === 'as')
            end = referenceNameStart(part, lo, end);
    }
    return Math.max(lo, end);
}
/** Where the name of the compound that ends at `end` (before "as internal standard") starts: walked back over its
 *  words and closed brackets, "dimethyl sulfone", "C6D6 (0.05%)", to a sign, an open bracket or a linking word, never
 *  before `lo`. Each step takes off one word or one bracket, so the walk is linear. */
function referenceNameStart(part, lo, end) {
    // bounded: every turn moves `end` back by one word or bracket at least, or stops
    for (;;) {
        let at = end;
        while (at > lo && /\s/.test(part[at - 1]))
            at--;
        if (at <= lo)
            return lo;
        if (CLOSES(part[at - 1])) {
            // (a closed bracket of the name, "(0.05%)", back to its own open bracket)
            let depth = 0, i = at - 1;
            for (; i >= lo; i--) {
                if (CLOSES(part[i]))
                    depth++;
                else if (OPENS(part[i]) && --depth === 0)
                    break;
            }
            if (i < lo)
                return end;
            end = i;
            continue;
        }
        let start = at;
        while (start > lo && !/[\s,;+&/()[\]]/.test(part[start - 1]))
            start--;
        if (start === at || /^(?:with|in|using|and|containing|plus|of)$/i.test(part.slice(start, at)))
            return end;
        end = start;
    }
}
const OPENS = (ch) => ch === '(' || ch === '[';
const CLOSES = (ch) => ch === ')' || ch === ']';
const NO_UNCLOSED = new Set();
/** The places of the brackets that no close matches, "(" only, or "(" and "[" too (`square`): no brackets. The shared
 *  empty set when there are none, so a cached reading holds no set of its own. In one pass. */
function unclosedOpens(text, square) {
    const open = [];
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '(' || (square && ch === '['))
            open.push(i);
        else if (ch === ')' || (square && ch === ']'))
            open.pop();
    }
    return open.length ? new Set(open) : NO_UNCLOSED;
}
/** Whether a line break at `at` ends a part: only after a frequency or a temperature, "1H NMR, 400 MHz" then "CDCl3"; a
 *  name or formula broken over two lines, "DMSO-" then "d6", "dimethyl" then "sulfoxide-d6", "CDCl3/" then "CD3OD", or a
 *  word that goes on, "CDCl3" then "capillary", is one part (rule-6 review of batch 1446). */
const breakEndsPart = (text, at) => text[at] === '\n' && /\d\s{0,3}(?:[kMG]?[Hh][Zz]|[°º˚℃]\s{0,2}C?|K)[ \t]*$/.test(text.slice(Math.max(0, at - 24), at));
/** The parts of a header, split at its commas and semicolons outside round or square brackets, and at a line break after a
 *  frequency or temperature (breakEndsPart): "acetone, external
 *  reference (TMS, CDCl3)" is two parts, not three, so a reference's bracket stays with its reference word. A bracket that
 *  is never closed is no bracket. In one pass (outside review of PR #1282). */
export function headerParts(text) {
    const unclosed = unclosedOpens(text, true);
    const out = [];
    let depth = 0, from = 0;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (OPENS(ch) && !unclosed.has(i))
            depth++;
        else if (CLOSES(ch))
            depth = Math.max(0, depth - 1);
        else if ((ch === ',' || ch === ';' || breakEndsPart(text, i)) && depth === 0) {
            out.push(text.slice(from, i));
            from = i + 1;
        }
    }
    out.push(text.slice(from));
    return out;
}
/** A header's text with each part (headerParts) read only up to where it turns to a reference (withoutReference;
 *  `outside`: only a reference kept outside the sample), the parts joined by commas: "CDCl3 capillary" and "external
 *  reference (TMS, CDCl3)" name no solvent of the sample. */
export const withoutReferences = (text, outside = false) => headerParts(text).map((x) => withoutReference(x, outside)).join(', ');
/** A report's text with each reference kept outside the sample (OUTSIDE_REFERENCE_WORDS: "CDCl3 capillary", "external
 *  lock", "external reference (TMS, CDCl3)") taken out from where it starts (referenceAt) only to the end of its own
 *  bracket, part or sentence: what follows, "… in DMSO-d6", is still read, and a peak's bracket it stands in stays closed
 *  ("4.79 (br s, D2O exchange, external lock)"). At most 40 references are taken out; past them the rest of the text is
 *  dropped (outside review of PR #1290). */
export function withoutOutsideReferences(text) {
    let out = '', rest = text;
    for (let n = 0; n < 40; n++) {
        const at = referenceAt(rest, true);
        if (at < 0)
            return out + rest;
        // (the cut ends at the close of the bracket it starts in (kept), or at a comma, semicolon, line break or sentence's
        // end outside the brackets it opens after it)
        let depth = 0, stop = rest.length;
        for (let i = at; i < rest.length; i++) {
            const ch = rest[i];
            if (OPENS(ch))
                depth++;
            else if (CLOSES(ch)) {
                if (depth === 0) {
                    stop = i;
                    break;
                }
                depth--;
            }
            else if (depth === 0 && (ch === ',' || ch === ';' || ch === '\n' || (ch === '.' && /^\.(?:\s|$)/.test(rest.slice(i, i + 2)) && i > at && !REFERENCE_WORDS.has(/[A-Za-z]{0,12}$/.exec(rest.slice(Math.max(0, i - 12), i))[0].toLowerCase())))) {
                stop = i;
                break;
            }
        }
        out += rest.slice(0, at) + ' ';
        rest = rest.slice(stop);
    }
    return out;
}
/** Whether one of the reference words (REFERENCE_WORDS) stands in the text. */
const holdsReferenceWord = (text) => {
    for (const w of text.matchAll(/[A-Za-z]+/g))
        if (REFERENCE_WORDS.has(w[0].toLowerCase()))
            return true;
    return false;
};
/** Whether the bracket that opens at `at` belongs to a reference: a reference word stands before it in its part, after
 *  the last comma, semicolon or bracket ("external reference (TMS, CDCl3)", "ref. [TMS, CDCl3]"); at most 80 characters back. */
export function bracketOfReference(text, at) {
    const lead = text.slice(Math.max(0, at - 80), at);
    let from = lead.length;
    while (from > 0 && !/[,;()[\]]/.test(lead[from - 1]))
        from--;
    return holdsReferenceWord(lead.slice(from));
}
/** The parts of a report's preamble, its brackets opened: split at commas, semicolons and a line break after a frequency or
 *  temperature (breakEndsPart), and each bracket's contents
 *  parts of their own, at any depth ("((CD3)2CO, 25 °C)" is "(CD3)2CO" and "25 °C"; "(CDCl3 (0.03% TMS), 298 K)" is
 *  "CDCl3", "0.03% TMS" and "298 K"). A bracket stays whole in its part when a letter, digit or hyphen follows it, a
 *  formula's "(CD3)2SO" or "[D6]-acetone", when it holds a reference word after a word of its part, "CDCl3
 *  (capillary)", or when a reference word stands before it in its part, "external reference (TMS, CDCl3)", so its
 *  solvent stays the reference's. A bracket that is never closed is no bracket. In one pass, at any depth (outside review of PR
 *  #1282). */
export function preambleParts(text) {
    const partner = new Map();
    const open = [];
    for (let i = 0; i < text.length; i++) {
        if (OPENS(text[i]))
            open.push(i);
        else if (CLOSES(text[i]) && open.length)
            partner.set(open.pop(), i);
    }
    // (how many reference words start before each place, so whether a bracket holds one is a subtraction: "CDCl3
    // (capillary)", "CDCl3 [capillary]"; a word never runs over a bracket, so one that starts inside it ends there)
    const refs = new Int32Array(text.length + 1);
    for (const w of text.matchAll(/[A-Za-z]+/g))
        if (REFERENCE_WORDS.has(w[0].toLowerCase()))
            refs[w.index + 1]++;
    for (let i = 1; i <= text.length; i++)
        refs[i] += refs[i - 1];
    const out = [];
    // (`written`: the part has text before this place, so a bracket here follows a word of it)
    let from = 0, checked = 0, reference = false, written = false;
    const cut = (at) => { out.push(text.slice(from, at)); from = at + 1; checked = from; reference = false; written = false; };
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === ',' || ch === ';' || breakEndsPart(text, i) || CLOSES(ch)) {
            cut(i);
            continue;
        }
        const close = OPENS(ch) ? partner.get(i) : undefined;
        if (close === undefined) {
            if (!/\s/.test(ch))
                written = true;
            continue;
        }
        // (each stretch of the part is looked at for a reference word once)
        if (!reference && refs[i] - refs[checked] > 0)
            reference = true;
        checked = i;
        // (kept whole too when it holds a reference word after a word of its part, "CDCl3 (capillary)", so the reference
        // stays with its solvent (a bracket around a whole part, "(CDCl3 (0.03% TMS), ref. TMS)", is still opened); and when
        // a hyphen follows it, "[D6]-acetone"; outside review of PR #1290)
        if (reference || (written && refs[close] - refs[i + 1] > 0) || /[A-Za-z0-9-]/.test(text[close + 1] ?? '')) {
            i = close;
            written = true;
            continue;
        }
        cut(i);
    }
    out.push(text.slice(from));
    return out;
}
/** A word before a number that makes it a compound's number, not a shift: "compound 1.2", "entry 3.1". */
export const NAMES_COMPOUND = /(?:^|[^A-Za-z])(?:compound|cmpd|product|entry|sample|isomer|no\.?)\s{1,3}$/i;
/** A unit after a number that makes it no shift: a temperature, concentration, amount, time, percentage, pressure,
 *  count of scans, length or coupling ("25 °C", "25 ºC", "25 ℃", "25 C", "25 deg C", "0.1 M", "2 mmol", "1 atm", "5 wt%",
 *  "16 scans", "5 mm", "8 Hz"), or a count of signals ("4 signals", "2 peaks"; outside review of PR #1290); a bare C,
 *  "25 C", is bareCelsius. */
const UNIT_AFTER = /^(?:\s{0,3}-?\s{0,3}(?:[°º˚℃]|deg(?:rees?)?\s{0,3}C(?![A-Za-z])|K(?![A-Za-z])|m?M(?![A-Za-z])|m?mol(?![A-Za-z])|m?g(?![A-Za-z])|m?L(?![A-Za-z])|µL|mm(?![A-Za-z])|atm(?![A-Za-z])|wt\s{0,3}%|%|h(?![A-Za-z])|min(?![A-Za-z])|scans?(?![A-Za-z])|(?:signals?|peaks?|lines?|resonances?|carbons?)(?![A-Za-z])|equiv|[Hh][Zz]))/;
/** A bare C after a number, "25 C" (after a space, before no letter, digit, brace, "=", "(" or "-": "13C", "170 C=O" and
 *  "128 C-2" are none). */
const BARE_C = /^\s{1,3}C(?![A-Za-z\d{=(-])/;
/** A carbon's label after its shift: "C", "Cq", "CH", "CH2", "CH3", "CD3". */
const CARBON_LABEL = /^\s{1,3}C(?:q|[HD][23₂₃]?)?(?![A-Za-z\d{=(-])/;
/** A shift with a carbon's label just before, and the separator after it: "128 CH, ", "170.5 C;", "60 CH2\n". */
const LABELLED_BEFORE = /(?:^|[^\w.])[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}$/;
/** A whole-number shift just before, with a carbon's label or none, and the separator after it: "14, ", "21 CH3; ". */
const WHOLE_BEFORE = /(?:^|[^\w.,])[-−]?\d{1,5}(?:\s{1,3}C(?:q|[HD][23₂₃]?)?)?\s{0,3}[,;\n]\s{0,3}$/;
/** The next item of a list: a separator and a number, read whole ("100.61", never "100.6" of it). */
const NEXT_NUMBER = /^\s{0,3}[,;\n]\s{0,3}[-−]?(\d{1,5}(?:[.,]\d{1,6})?)(?!\d|[.,]\d)/;
/** A frequency's unit: "MHz" after a number. */
const MHZ_AFTER = /^\s{0,3}-?\s{0,3}[Mm][Hh][Zz]/;
/** Whether the number from `start` to `end` with a bare C after it is a temperature, "25 C", not a carbon's shift with
 *  its label. A whole number is a shift with its label in a list of whole numbers (one just before it, labeled or not:
 *  "128 CH, 60 C", "60, 21, 14, 171 C"), with a bracket of details after it ("171 C (C=O)"), or with one of the list
 *  after it ("170 C, 128 CH", "170 C, 128.4"; a decimal with a unit after it, "25 C, 3.5 h", "25 C, 0.1 M", or a
 *  frequency, "25 C, 100.61 MHz", is none); a labeled decimal before it, "14.19 CH3; 25 C", makes it no shift. A decimal
 *  is a shift with its label after a labeled shift ("60.49 CH2, 171.36 C") or before any shift of the list that is no
 *  condition ("170.5 C, 128.4"), and a temperature otherwise ("171.36, 60.49, 25.0 C") (outside review of PRs #1282 and
 *  #1290). */
function bareCelsius(text, start, end) {
    const c = BARE_C.exec(text.slice(end, end + 8));
    if (!c)
        return false;
    const after = end + c[0].length;
    if (/^\s{0,3}\(/.test(text.slice(after, after + 4)))
        return false;
    const before = text.slice(Math.max(0, start - 40), start);
    const decimal = /[.,]/.test(text.slice(start, end));
    if (decimal ? LABELLED_BEFORE.test(before) : WHOLE_BEFORE.test(before))
        return false;
    const rest = text.slice(after, after + 40);
    const next = NEXT_NUMBER.exec(rest);
    if (!next)
        return true;
    const tail = rest.slice(next[0].length);
    if (decimal || /[.,]/.test(next[1]))
        return UNIT_AFTER.test(tail) || MHZ_AFTER.test(tail);
    return !CARBON_LABEL.test(tail);
}
/** Whether the number that ends at `end` (and starts at `start`) is a condition, not a shift: a unit after it (UNIT_AFTER),
 *  a year ("2019"), or a number with a bare C that is a temperature (bareCelsius). */
export const isCondition = (text, start, end) => {
    if (UNIT_AFTER.test(text.slice(end, end + 40)))
        return true;
    const n = text.slice(start, end).replace(/[.,]+$/, '');
    // (a year with the stop or comma after it read, "2019.", is a year too)
    return /^(?:19|20)\d\d$/.test(n) || (/^[-−]?\d+(?:[.,]\d+)?$/.test(n) && bareCelsius(text, start, start + n.length));
};
/** A bracket that is no header: a literature comparison ("(cf. lit. 300 MHz, acetone)"), or one with a coupling in it. */
const NOT_HEADER = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/i;
// (the same, to find every one in one pass: written out as a literal, never built from text)
const NOT_HEADER_ALL = /\b(?:cf|lit|see|compare|literature)\b|\bJ\s{0,3}=/gi;
/** Words just before a bracket that make it a literature comparison: "cf. lit. (300 MHz, acetone)". */
const QUALIFIED = /(?:^|[^A-Za-z])(?:cf|lit|see|compare|literature)\.?\s{0,3}$/i;
/** Words just before a bracket that make it a literature comparison for withoutLiteratureBrackets: "cf. (…)", "compare (…)",
 *  "literature (…)", "lit. (…)", "cf. lit (…)"; never a pointer, "see (400 MHz, CDCl3)", nor a bare "lit" in a sentence, "spectrum matched
 *  lit (CDCl3)", whose brackets may be the report's own (rule-6 review of batch 1446). */
const LITERATURE_BEFORE = /(?:^|[^A-Za-z])(?:(?:cf\.?|compare)(?:\s{0,3}lit\.?)?|literature|lit\.)\s{0,3}$/i;
/** The same words at a bracket's start: "(cf. lit. 300 MHz, acetone)", "(lit. 300 MHz)"; never "(see below, 400 MHz)",
 *  nor a header that starts with a note in brackets of its own, "((cf. Fig. 2), 400 MHz, CDCl3)". */
const LITERATURE_START = /^\s{0,3}(?:cf\b|compare\b|literature\b|lit\.)/i;
/** The text with each bracket (round or square) that is a literature comparison blanked, its length kept: one with a
 *  literature word before it, "cf. lit. (300 MHz, acetone)", or at its start, "(cf. lit. 300 MHz, acetone)". For the
 *  preamble's readers of the solvent and frequency, as reportHeaders leaves such a bracket out of the header. A bracket
 *  that is never closed is no bracket. In one pass. */
export function withoutLiteratureBrackets(text) {
    if (!/cf|lit|compare/i.test(text))
        return text;
    const unclosed = unclosedOpens(text, true);
    const open = [];
    // (where each blanked bracket starts and ends; an inner one is inside its outer one, so the last outer one found is kept)
    const cuts = [];
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (OPENS(ch) && !unclosed.has(i))
            open.push(i);
        else if (CLOSES(ch) && open.length) {
            const at = open.pop();
            if (LITERATURE_BEFORE.test(text.slice(Math.max(0, at - 24), at)) || LITERATURE_START.test(text.slice(at + 1, Math.min(i, at + 40)))) {
                while (cuts.length && cuts[cuts.length - 1][0] > at)
                    cuts.pop();
                cuts.push([at, i + 1]);
            }
        }
    }
    if (!cuts.length)
        return text;
    let out = '', from = 0;
    for (const [a, b] of cuts) {
        out += text.slice(from, a) + ' '.repeat(b - a);
        from = b;
    }
    return out + text.slice(from);
}
/** The text with the literature brackets of its preamble blanked (withoutLiteratureBrackets), its length kept, when the
 *  report's own numbers follow: "13C NMR; cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5" has two measured shifts, not four. A
 *  text whose only numbers are in the bracket is left as it is. */
export function withoutLiteratureList(text) {
    const end = preambleEnd(text);
    if (end >= text.length || !/\d/.test(text.slice(end)))
        return text;
    return withoutLiteratureBrackets(text.slice(0, end)) + text.slice(end);
}
/** A δ heading with the frequency after it, "δC, 100.6 MHz,": part of the preamble. */
const DELTA_FREQUENCY = /^[HC]?\s{0,3}[,:]?\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}(?!mHz)[Mm][Hh][Zz]/;
/** A number glued to a δH or δC heading, "δH7.26". */
const gluedToDelta = (text, i) => (text[i - 1] === 'H' || text[i - 1] === 'C') && (text[i - 2] === 'δ' || text.slice(i - 3, i - 1) === '𝛿');
/** Where the preamble of a report ends and its first shifts stand, in one pass over the text. Only what comes after
 *  the first "NMR" label is read (a "Rf 0.35" or "0.25 g" before it is no shift), and only outside brackets (a "(" with
 *  no ")" is no bracket). The preamble ends at the first δ (also the math italic 𝛿; but a δ heading with its frequency,
 *  "δC, 100.6 MHz, 170.5", is part of it), the first shift-like token, a run of bare numbers ("170, 128, 21"), the end
 *  of a sentence (not the full stop of "ref." or "cf."), or, after the label, the first colon that does not follow the
 *  label at once ("13C NMR: 100.6 MHz, acetone, δ …" goes on past "NMR:"). A line break or ";" ends no preamble:
 *  "1H NMR, 400 MHz; acetone; δ …" names its solvent after it. */
function scanOnce(text) {
    const label = text.search(/NMR/i);
    let from = 0;
    if (label >= 0) {
        from = label + 3;
        // (a colon straight after the label, "13C NMR:", is the label's own)
        let j = from;
        while (j < text.length && j - from < 4 && /\s/.test(text[j]))
            j++;
        if (text[j] === ':')
            from = j + 1;
    }
    // (the "(" that no ")" closes: not a bracket; one shared empty set when every bracket is closed, as nearly always, so
    // the cached scans hold no set of their own; outside review of PR #1282)
    const unclosed = unclosedOpens(text, false);
    let depth = 0;
    for (let i = 0; i < from; i++) {
        if (text[i] === '(' && !unclosed.has(i))
            depth++;
        else if (text[i] === ')')
            depth = Math.max(0, depth - 1);
    }
    const out = { end: -1, shift: -1, delta: -1, afterDelta: -1, weak: -1, lastNumber: -1, unclosed };
    for (let i = from; i < text.length; i++) {
        const ch = text[i];
        if (ch === '(') {
            if (unclosed.has(i))
                continue;
            BRACKETED_DECIMAL.lastIndex = i;
            if (BRACKETED_DECIMAL.test(text)) {
                if (out.shift < 0)
                    out.shift = i;
                if (out.end < 0 && depth === 0)
                    out.end = i;
            }
            depth++;
            continue;
        }
        if (ch === ')') {
            depth = Math.max(0, depth - 1);
            continue;
        }
        if (/\d/.test(ch)) {
            // (a number that starts after no letter, digit or point; a frequency is no number here)
            const prev = text[i - 1] ?? '';
            if (/[\w.]/.test(prev) && !gluedToDelta(text, i))
                continue;
            FREQUENCY_AT.lastIndex = i;
            if (FREQUENCY_AT.test(text)) {
                i = FREQUENCY_AT.lastIndex - 1;
                continue;
            }
            let digits = i;
            while (digits < text.length && /[\d.,]/.test(text[digits]) && digits - i < 12)
                digits++;
            // (a number with a unit after it, "25 °C", "0.1 M", or a year, "2019", is no shift: a header with only
            // these after it is still after the shifts, "7 (ArH), 2 (CH3) (400 MHz, CDCl3), 25 °C")
            if (!isCondition(text, i, digits))
                out.lastNumber = digits;
            if (depth > 0) {
                i = digits - 1;
                continue;
            }
        }
        if (depth > 0)
            continue;
        // (a ";" or a line break is a part's end, as the solvent readers split the header: "1H NMR, 400 MHz; acetone; δ …"
        // goes on past it; the full stop of a short word, "ref. TMS", ends no sentence)
        if (ch === '.') {
            SENTENCE_END.lastIndex = i;
            if (out.end < 0 && !/\d/.test(text[i - 1] ?? '') && SENTENCE_END.test(text) && !ABBREVIATION.test(text.slice(Math.max(0, i - 8), i)) && !REFERENCE_WORDS.has(/[A-Za-z]{0,12}$/.exec(text.slice(Math.max(0, i - 12), i))[0].toLowerCase()))
                out.end = i;
            continue;
        }
        if (ch === 'δ' || text.startsWith('𝛿', i)) {
            const after = i + (ch === 'δ' ? 1 : 2);
            const f = DELTA_FREQUENCY.exec(text.slice(after, after + 40));
            if (f && out.end < 0) {
                i = after + f[0].length - 1;
                continue;
            }
            if (out.end < 0)
                out.end = i;
            if (out.delta < 0)
                out.delta = i;
            continue;
        }
        if (ch === ':' && label >= 0 && out.end < 0) {
            out.end = i;
            continue;
        }
        if (/[\d\-−]/.test(ch)) {
            // (a token starts after no letter, digit or point; or glued to a δH or δC heading, "δH7.26")
            const prev = text[i - 1] ?? '';
            if (/[\w.]/.test(prev) && !gluedToDelta(text, i))
                continue;
            // (a compound's number, "compound 1.2", "entry 3": no shift)
            if (/\d/.test(ch) && NAMES_COMPOUND.test(text.slice(Math.max(0, i - 12), i))) {
                while (i + 1 < text.length && /[\d.,]/.test(text[i + 1]))
                    i++;
                continue;
            }
            if (/\d/.test(ch) && out.delta >= 0 && out.afterDelta < 0)
                out.afterDelta = i;
            if (/\d/.test(ch)) {
                WEAK_TOKEN.lastIndex = i;
                if (out.weak < 0 && WEAK_TOKEN.test(text))
                    out.weak = i;
                BARE_RUN.lastIndex = i;
                if (out.end < 0 && BARE_RUN.test(text))
                    out.end = i;
            }
            SHIFT_TOKEN.lastIndex = i;
            if (SHIFT_TOKEN.test(text)) {
                if (out.shift < 0)
                    out.shift = i;
                if (out.end < 0)
                    out.end = i;
            }
        }
    }
    const n = text.length;
    return { ...out, end: out.end < 0 ? n : out.end, shift: out.shift < 0 ? n : out.shift };
}
// (each report is read by several checks in turn: the last few texts' scans are kept, as they cost a pass each)
const scanned = new Map();
function scan(text) {
    let out = scanned.get(text);
    if (out)
        return out;
    out = scanOnce(text);
    if (scanned.size >= 64)
        scanned.delete(scanned.keys().next().value);
    scanned.set(text, out);
    return out;
}
/** Where the preamble of a report (its label, header and solvent) ends: see `scan`; the text's length when nothing ends it. */
export const preambleEnd = (text) => scan(text).end;
/** Where the last number of a report that is no frequency, unit or year ends (`scan`); -1 when there is none. */
export const lastNumberEnd = (text) => scan(text).lastNumber;
/** A peak list with no δ that starts at `at` (after spaces and commas): a whole or decimal number, after a short label or
 *  none ("170", "C=O 170"), with ",", ";" or a line break and another number after it ("170, 128.4", "C=O 170, CH 128.4");
 *  or two shifts each with a carbon's label after it ("171 C, 60 CH2"; outside review of PR #1282), or a whole number with
 *  a carbon's label and a decimal after it ("170 C, 128.4"; outside review of PR #1290); or a label with its
 *  shift in brackets ("C1 (170.5)"). Not a year, "2019, 2020", nor a number with a unit
 *  ("25 °C, 170.5": the separator follows the number at once), nor a name's locants, "1,2-dichloroethane", "2,2'-bipyridine"; a semicolon
 *  may stand before the list, "(101 MHz, CDCl3); 170, 128.4" (outside review of PR #1282). (sticky, every gap bounded) */
const LIST_START = /[\s,;]{0,6}(?:[A-Z][A-Za-z0-9=]{0,5}\s{1,3})?([-−]?\d{1,5}(?:[.,]\d{1,6})?)(?![\d,'′]{0,40}[-‐][A-Za-z])\s{0,3}(?:[,;]|\n)\s{0,3}(?:[A-Z][A-Za-z0-9=]{0,5}\s{1,3})?[-−]?\d|[\s,;]{0,6}[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}[-−]?\d{1,5}(?:[.,]\d{1,6})?\s{1,3}C(?:q|[HD][23₂₃]?)?(?![A-Za-z\d{=(-])|[\s,;]{0,6}[-−]?\d{1,5}\s{1,3}C(?:q|[HD][23₂₃]?)?\s{0,3}[,;\n]\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}(?!\d)|[\s,;]{0,6}[A-Z][a-z]?-?\d{1,3}[a-z']{0,3}\s{0,3}\(\s{0,3}[-−]?\d{1,5}[.,]\d{1,6}\s{0,3}\)/y;
export function listStartsAt(text, at) {
    LIST_START.lastIndex = at;
    const m = LIST_START.exec(text);
    if (!m)
        return false;
    return !m[1] || !/^[-−]?(?:19|20)\d\d$/.test(m[1]);
}
/** For each "(" of the text, the "(" of the bracket around it (-1 at the top level), in one pass. */
function enclosing(text) {
    const out = new Map();
    const open = [];
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '(') {
            out.set(i, open.length ? open[open.length - 1] : -1);
            open.push(i);
        }
        else if (text[i] === ')')
            open.pop();
    }
    return out;
}
let lastHeaders = null;
/** Every bracket of the report that holds a frequency and is no literature comparison ("(cf. lit. 300 MHz)",
 *  "cf. lit. (300 MHz)", "(cf. lit. (300 MHz, acetone))"), in order. `late`: the shifts stand before it ("1H NMR δ
 *  7.26 (s, 1H) (400 MHz, CDCl3)"): a decimal or a number with a peak's details in brackets, a number after a δ, a
 *  bracketed decimal ("C1 (170.5)"), or, when no number follows the bracket, a whole number with a bracket ("7 (ArH),
 *  2 (CH3) (400 MHz, CDCl3)"). In one pass, and remembered for the last text (a report's readers each ask). */
export function reportHeaders(text) {
    if (lastHeaders?.text === text)
        return lastHeaders.out;
    const out = [];
    const s = scan(text);
    let around = null;
    // (where each literature word or coupling stands, found once: whether one stands in a bracket before a header is a search)
    let words = null;
    const wordEnds = [];
    const wordBetween = (from, to) => {
        if (!words) {
            words = [];
            NOT_HEADER_ALL.lastIndex = 0;
            for (let w = NOT_HEADER_ALL.exec(text); w; w = NOT_HEADER_ALL.exec(text)) {
                words.push(w.index);
                wordEnds.push(w.index + w[0].length);
            }
        }
        let lo = 0, hi = words.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (words[mid] < from)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo < words.length && wordEnds[lo] <= to;
    };
    HEADER_ALL.lastIndex = 0;
    for (let m = HEADER_ALL.exec(text); m; m = HEADER_ALL.exec(text)) {
        const index = m.index;
        // (not a number of more digits than a frequency has, "(12345 MHz, CDCl3)", whose last four the lazy text before
        // it would leave: FREQUENCY reads none after a digit or point either; outside review of PR #1244)
        let no = NOT_HEADER.test(m[0]) || /[\d.]$/.test(m[1]) || QUALIFIED.test(text.slice(Math.max(0, index - 24), index));
        if (!no) {
            // (inside a bracket that is a literature comparison itself, however far before the header its words stand
            // and at any depth: "(cf. lit. … (a) (300 MHz, acetone))"; at most 64 brackets out)
            around ??= enclosing(text);
            let outer = around.get(index) ?? -1;
            // (a "(" that no ")" closes is no bracket: its words are not read, "1H NMR (see … (400 MHz, CDCl3)")
            for (let n = 0; outer >= 0 && !no && n < 64; n++, outer = around.get(outer) ?? -1) {
                if (s.unclosed.has(outer))
                    continue;
                no = wordBetween(outer + 1, index) || QUALIFIED.test(text.slice(Math.max(0, outer - 24), outer));
            }
        }
        if (!no) {
            const late = s.shift < index || (s.afterDelta >= 0 && s.afterDelta < index) || (s.weak >= 0 && s.weak < index && s.lastNumber < index + m[0].length);
            // (a thousands group, "(1,000 MHz, CDCl3)", is the frequency whole, as frequencyWritten reads it)
            let before = m[1], freq = m[2];
            if (before.endsWith(',')) {
                const c = afterComma(text, index + before.length, freq);
                if (c.whole) {
                    before = before.slice(0, before.length - c.lead.length - 1);
                    freq = c.value;
                }
            }
            out.push({ index, length: m[0].length, before, freq, after: m[3], late });
        }
        HEADER_ALL.lastIndex = no ? index + 1 : index + m[0].length;
    }
    lastHeaders = { text, out };
    return out;
}
/** The header of a report, "(400 MHz, CDCl3)": the first bracket with a frequency that no shift stands before
 *  ("δH (400 MHz, CDCl3) 7.26", "1H NMR (δ, ppm, 400 MHz, DMSO): 7.26"); with none, the first one after the shifts
 *  ("1H NMR δ 7.26 (s, 1H) (400 MHz, CDCl3)", `late`). A literature comparison "(cf. lit. 300 MHz, acetone)" is
 *  neither. [index, length] of the match in the text, `before` and `after` the frequency inside it, and the
 *  frequency as written. One reader for Check NMR Data and the SI Project checks. */
export function reportHeader(text) {
    const all = reportHeaders(text);
    return all.find((h) => !h.late) ?? all[0] ?? null;
}
/** The frequency of a report as written: its header's, else one written before the first shift
 *  ("13C NMR, 100.6 MHz, δ 170.5"), else a header after the shifts; never an unbracketed one after the shifts ("cf. lit. 300 MHz"). */
export function reportFrequency(text) {
    // (an early header's, else one in the preamble, else a late header's: a later bracket never overrides an earlier frequency)
    const all = reportHeaders(text);
    const early = all.find((h) => !h.late);
    if (early)
        return early.freq.replace(',', '.');
    // (not a literature comparison's bracket in the preamble, "1H NMR; cf. lit. (300 MHz, acetone); δ 7.26")
    return frequencyWritten(withoutLiteratureBrackets(text.slice(0, preambleEnd(text)))) ?? all[0]?.freq.replace(',', '.') ?? null;
}
