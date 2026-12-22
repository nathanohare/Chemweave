// A nucleus in text, whose mass number is raised: before "NMR" ("1H NMR", "1H–NMR") or around a decoupling brace
// ("13C{1H}", "13C {1H, 19F}"), never an integration ("(m, 2H)"). One pattern for the SI's text and a document's.
import { guarded } from '../regex-behind';
// (the elements are the same in each pattern, and in the braces of a decoupled spectrum: "{1H}", "{1H, 19F}"; not "{OMe}", "{C}" or "{see SI}")
// (a brace straight after is one as it is typed, "13C{"; after a space it must hold nuclei. A dash with spaces on both sides
// is a dash between words, "2H - NMR tube". The last two are a nucleus in the braces, the last one with others after it)
const PATTERN = /(\d{1,3})(H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)(?=\s*NMR\b|[-‐‑–—−]\s?NMR\b|\{|\s\{\s?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)(?:\s?,\s?(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?)?(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)){0,5}\s?\}|\}|\s\}|(?:\s?,\s?\d{1,3}\s?(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)){1,5}\s?\})/g;
// (a mass number raised already can be a piece of text of its own, before the "C{1H, 19F}" of this one)
const HEADED = /(?:^(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})?|[^A-Za-z0-9][\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)\s?\{[^{}]{0,40}$/;
/** A nucleus, group 1 its mass number and 2 its element. */
export const NUCLEUS = guarded(PATTERN, (m, text) => {
    if (m.index && /[A-Za-z0-9]/.test(text[m.index - 1]))
        return false;
    // (a list of nuclei in braces is one after a nucleus only: not the atoms of "C6H5{2H, 3C}")
    return !/^\s?,|^\s\}/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 2)) || HEADED.test(text.slice(Math.max(0, m.index - 60), m.index));
});
/** What stands between a nucleus and the end of the heading typed so far: "NMR", its braces, or the rest of the list in them. */
export const AFTER_NUCLEUS = /^(?:\s*NMR|[-‐‑–—−]\s?NMR|\s?,[^{}]{0,40}\}|\s\{\s?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)(?:\s?,\s?(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\s?)?(?:H|C|F|P|B|N|Si|Se|Sn|Pt|Li|O|Al)){0,5}\s?\}(?:\s{0,3}[-‐‑–—−]?\s?NMR)?)$/;
