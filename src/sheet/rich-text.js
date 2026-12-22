// Formatting on part of a cell's text (issue #503): a word or two bold, italic or underlined, as
// Excel keeps it when part of the text is selected while typing and made bold. The text is kept
// as runs, each with its own look on top of the cell's; only typed text has them (a formula's or
// a number's answer has one look throughout, as in Excel).
import { readTyped } from './values';
import { chemPieces } from './cell-text';
const KEYS = ['bold', 'italic', 'underline', 'ukind', 'strike', 'color', 'pos', 'font', 'size', 'xr'];
/** A look without its unset parts. */
export function cleanLook(l) {
    const out = {};
    if (!l)
        return out;
    for (const k of KEYS) {
        const v = l[k];
        if (v === undefined || v === null || v === '')
            continue;
        out[k] = v;
    }
    return out;
}
const unset = (v) => (v === '' || v === null ? undefined : v);
export function sameLook(a, b) {
    for (const k of KEYS)
        if (unset(a?.[k]) !== unset(b?.[k]))
            return false;
    return true;
}
const plain = (l) => !l || KEYS.every((k) => unset(l[k]) === undefined);
/** A run's look over its cell's: what shows (bold where either says so, unless the run says not). */
export function lookOver(cell, run) {
    const out = { ...(cell ?? {}) };
    if (!run)
        return out;
    for (const k of KEYS) {
        const v = unset(run[k]);
        if (v !== undefined)
            out[k] = v;
    }
    if (out.pos === 'base')
        delete out.pos;
    return out;
}
/**
 * Text in pieces of one look each, as the grid shows it: its chemistry (C9H8O4, when `style.chem`)
 * and its runs' looks (a bold word, one per character in `looks`) over the cell's own. Shared by
 * the grid and by copying cells as HTML, so a paste shows what the grid shows.
 */
export function lookPieces(text, style, looks) {
    const chem = [];
    if (style?.chem)
        for (const p of chemPieces(text))
            for (let i = 0; i < p.text.length; i++)
                chem.push({ ...(p.pos !== 'base' ? { pos: p.pos } : {}), ...(p.italic ? { italic: true } : {}) });
    const out = [];
    for (let i = 0; i < text.length; i++) {
        const look = lookOver({ ...style, ...(chem[i]?.italic ? { italic: true } : {}), ...(chem[i]?.pos ? { pos: chem[i].pos } : {}) }, looks[i]);
        const key = JSON.stringify([look.bold, look.italic, look.underline, look.ukind, look.strike, look.color, look.pos, look.font, look.size]);
        const last = out[out.length - 1];
        if (last && last.key === key)
            last.text += text[i];
        else
            out.push({ text: text[i], look, key });
    }
    return out;
}
/** The text a cell shows for what was typed: without the apostrophe that keeps 0123 as text. */
export function typedText(input) {
    return input.startsWith("'") ? input.slice(1) : input;
}
/** Can typing like this keep formatting on part of it? Only text does: not a formula, number, date or TRUE. */
export function canHoldRuns(input) {
    if (!input || input.startsWith('='))
        return false;
    return typeof readTyped(input).value === 'string';
}
/** A cell's runs when they still fit its text (undefined for a cell with one look throughout). */
export function runsOf(cell) {
    const runs = cell?.runs;
    if (!runs?.length || !cell?.input || !canHoldRuns(cell.input))
        return undefined;
    let joined = '';
    for (const r of runs)
        joined += r.text;
    return joined === typedText(cell.input) ? runs : undefined;
}
/** One look for each character (UTF-16 unit) of the text. */
export function looksOf(text, runs) {
    const out = [];
    if (runs)
        for (const r of runs) {
            const l = cleanLook(r);
            for (let i = 0; i < r.text.length; i++)
                out.push(l);
        }
    while (out.length < text.length)
        out.push({});
    out.length = text.length;
    return out;
}
/** Runs from a look for each character: undefined when nothing differs from the cell's own look. */
export function runsFrom(text, looks) {
    if (!text || looks.slice(0, text.length).every(plain))
        return undefined;
    const out = [];
    for (let i = 0; i < text.length; i++) {
        const l = cleanLook(looks[i]);
        const last = out[out.length - 1];
        // never split a surrogate pair between runs
        const low = i > 0 && /[\uDC00-\uDFFF]/.test(text[i]) && /[\uD800-\uDBFF]/.test(text[i - 1]);
        if (last && (low || sameLook(last, l)))
            last.text += text[i];
        else
            out.push({ ...l, text: text[i] });
    }
    return out;
}
/**
 * The looks after the text changed from `before` to `after`: what stayed keeps its look, and
 * typed characters take the look of the one before them (as in Excel), or `typing` when set
 * (Bold pressed with nothing selected, then typing).
 */
export function spliceLooks(before, after, looks, typing, caret) {
    // (`caret`: where the caret is in `after` once the change is made, the end of what was typed or
    // where text was taken out. It says which of two alike characters changed: deleting the first a
    // of "aa" leaves the second's look, not the first's)
    // The caret only breaks a tie: when limiting the shared start and end by it keeps as many
    // characters as the plain diff does. A change away from the caret (autocorrect of an earlier
    // word) keeps the plain diff, so text between the change and the caret keeps its looks.
    const grew = Math.max(0, after.length - before.length);
    const at = caret === undefined || !Number.isInteger(caret) ? null : Math.max(0, Math.min(after.length, caret));
    const max = Math.min(before.length, after.length);
    const shared = (pMax, sLimit) => {
        let p = 0;
        while (p < pMax && before[p] === after[p])
            p++;
        const sMax = sLimit(p);
        let s = 0;
        while (s < sMax && before[before.length - 1 - s] === after[after.length - 1 - s])
            s++;
        return [p, s];
    };
    let [p, s] = shared(max, (p0) => max - p0);
    if (at !== null) {
        const [pc, sc] = shared(Math.min(max, Math.max(0, at - grew)), (p0) => Math.min(max - p0, after.length - at));
        if (pc + sc === p + s)
            [p, s] = [pc, sc];
    }
    const added = after.length - p - s;
    const like = typing ?? looks[p - 1] ?? looks[p + (before.length - p - s)] ?? {};
    return [...looks.slice(0, p), ...Array.from({ length: added }, () => ({ ...like })), ...looks.slice(before.length - s)];
}
/**
 * Turn a look on for the characters from `start` to `end`, or off when all of them have it
 * (`base`: whether the cell itself has it, as a bold cell does).
 */
export function toggleLooks(looks, start, end, key, base = false) {
    const on = !looks.slice(start, end).every((l) => l[key] ?? base);
    return looks.map((l, i) => (i >= start && i < end ? cleanLook({ ...l, [key]: on === base ? undefined : on }) : l));
}
/** The look Bold, Italic… give what is typed next, when pressed with nothing selected. */
export function toggledLook(look, key, base = false) {
    const on = !(look[key] ?? base);
    return cleanLook({ ...look, [key]: on === base ? undefined : on });
}
/** The runs written over a cell's typed text (without its leading apostrophe), from the typing box's looks. */
export function runsForInput(input, looks) {
    if (!canHoldRuns(input))
        return undefined;
    const skip = input.startsWith("'") ? 1 : 0;
    return runsFrom(input.slice(skip), looks.slice(skip));
}
/** The typing box's looks for a cell's typed text (the apostrophe, if any, plain). */
export function looksForInput(input, runs) {
    const skip = input.startsWith("'") ? 1 : 0;
    return [...(skip ? [{}] : []), ...looksOf(input.slice(skip), runs)];
}
export function sameRuns(a, b) {
    if (!a?.length || !b?.length)
        return !a?.length && !b?.length;
    if (a.length !== b.length)
        return false;
    return a.every((r, i) => r.text === b[i].text && sameLook(r, b[i]));
}
