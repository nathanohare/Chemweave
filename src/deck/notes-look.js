// Speaker notes with formatting: bold, italic, underline or struck-through words, and bulleted
// lines. The notes stay plain text everywhere else (the slide show, printing, search), with a
// bulleted line starting "• "; the looks are kept beside the text, for the Notes pane and for
// PowerPoint, and count only while the text is still theirs.
import { cleanLook, runsFrom } from '../sheet/rich-text';
/** What starts a bulleted line of the notes. */
export const NOTE_BULLET = '• ';
/** The looks each notes character has: from `look` when it belongs to `text`, otherwise none. */
export function notesCharLooks(text, look) {
    if (!look || look.text !== text)
        return Array.from({ length: text.length }, () => ({}));
    const out = [];
    for (const r of look.runs) {
        const { text: t, ...l } = r;
        for (let i = 0; i < t.length; i++)
            out.push(cleanLook(l));
    }
    return out.length === text.length ? out : Array.from({ length: text.length }, () => ({}));
}
/**
 * Notes' looks as one text, to tell whether they changed ('' for none): each character's look, so
 * the same looks split into runs another way are the same.
 */
export function notesLookKey(text, look) {
    const each = notesCharLooks(text, look);
    return each.some((l) => Object.keys(l).length) ? JSON.stringify(each) : '';
}
/** The looks to keep for notes typed as `text` with these looks (none when all plain). */
export function notesLookOf(text, looks) {
    const runs = runsFrom(text, looks);
    return runs ? { text, runs } : undefined;
}
/**
 * Bullets on or off for the lines a selection (start to end) touches: off when they all have
 * one, on otherwise. The edits to make, last first, so each one's place is still right.
 */
export function bulletEdits(text, start, end) {
    const lines = [];
    // (lastIndexOf with -1 looks at the very start, so a caret there on an empty first line would be taken for the line after it)
    let at = start > 0 ? text.lastIndexOf('\n', start - 1) + 1 : 0;
    for (;;) {
        lines.push(at);
        const next = text.indexOf('\n', at);
        if (next < 0 || next >= end || (next + 1 >= end && end > start))
            break;
        at = next + 1;
    }
    const all = lines.every((p) => text.startsWith(NOTE_BULLET, p));
    return lines.reverse().flatMap((p) => {
        if (all)
            return [{ at: p, remove: NOTE_BULLET.length, insert: '' }];
        return text.startsWith(NOTE_BULLET, p) ? [] : [{ at: p, remove: 0, insert: NOTE_BULLET }];
    });
}
/** The notes as paragraphs: each line's text (without its bullet), whether it has one, and its runs. */
export function notesParagraphs(text, look) {
    const looks = notesCharLooks(text, look);
    const out = [];
    let at = 0;
    for (const line of text.split('\n')) {
        const bullet = line.startsWith(NOTE_BULLET);
        const from = at + (bullet ? NOTE_BULLET.length : 0);
        const body = text.slice(from, at + line.length);
        out.push({ bullet, runs: runsFrom(body, looks.slice(from, at + line.length)) ?? (body ? [{ text: body }] : []) });
        at += line.length + 1;
    }
    return out;
}
/** Show notes in `el` (the Presenter View's), with their bold, italic and underlined words. */
export function showNotesIn(el, text, look) {
    el.textContent = '';
    const looks = notesCharLooks(text, look);
    for (const r of runsFrom(text, looks) ?? [{ text }]) {
        const span = document.createElement('span');
        span.textContent = r.text;
        if (r.bold)
            span.style.fontWeight = 'bold';
        if (r.italic)
            span.style.fontStyle = 'italic';
        const lines = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
        if (lines)
            span.style.textDecoration = lines;
        el.append(span);
    }
}
