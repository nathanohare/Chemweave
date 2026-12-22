// Comments, as in Word (Review > New Comment): a note on a stretch of the text, with who wrote it
// and when, replies under it, and a Resolved mark. The text a comment is on keeps the comment's
// id on its runs ("cmt", ids joined by commas, as overlapping comments share text), so the
// comment stays on its words however the text around them changes; the comments themselves are
// kept with the document by id. A comment whose words have all been deleted is not shown, and is
// left out of saved files, but comes back with Undo.
//
// Slides use the same notes (CommentNote, a thread with replies), pinned to a point on the slide.
import * as rt from '../richtext';
const NOTE_LOOKS = ['bold', 'italic', 'underline', 'strike', 'sub', 'sup'];
/** A note's pieces with their looks, or null when it has none (or they no longer say what its text says). */
export function noteRuns(n) {
    return n.runs?.length && n.runs.map((r) => r.text).join('') === n.text ? n.runs : null;
}
/** Pieces with only the looks a note keeps, those next to each other with the same look joined, and null when none has a look. */
export function cleanNoteRuns(runs) {
    const out = [];
    for (const r of runs) {
        if (!r.text)
            continue;
        const c = { text: r.text };
        for (const k of NOTE_LOOKS)
            if (r[k])
                c[k] = true;
        if (c.sub && c.sup)
            delete c.sup;
        const last = out[out.length - 1];
        if (last && NOTE_LOOKS.every((k) => !!last[k] === !!c[k]))
            last.text += c.text;
        else
            out.push(c);
    }
    return out.some((r) => NOTE_LOOKS.some((k) => r[k])) ? out : null;
}
/**
 * A note with new text and its words' looks, as set on its card: the note itself when neither
 * changed (so that nothing is made an undo step). Looks taken off are kept as an empty list (its
 * looks are known: none), and a note that had none and was given none is left without.
 */
export function withNoteRuns(n, text, runs) {
    const got = runs ? cleanNoteRuns(runs) : null;
    const r = got && got.map((x) => x.text).join('') === text ? got : null;
    if (n.text === text && JSON.stringify(noteRuns(n)) === JSON.stringify(r))
        return n;
    const { runs: had, ...rest } = n;
    return { ...rest, text, ...(r ? { runs: r } : had !== undefined ? { runs: [] } : {}) };
}
/** The pieces of a note's text from `from` to `to` (a line of it). */
export function sliceNoteRuns(runs, from, to) {
    const out = [];
    let at = 0;
    for (const r of runs) {
        const a = Math.max(from, at), b = Math.min(to, at + r.text.length);
        if (b > a)
            out.push({ ...r, text: r.text.slice(a - at, b - at) });
        at += r.text.length;
    }
    return out;
}
/** The ids of the comments on a run. */
export function cmtIds(s) {
    if (!s)
        return [];
    return s.split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 0);
}
/** Ids as kept on a run (sorted, so runs with the same comments join up), or undefined for none. */
export function cmtString(ids) {
    const list = [...new Set(ids)].sort((a, b) => a - b);
    return list.length ? list.join(',') : undefined;
}
/** Where each comment is in the text: from its first marked character to the end of its last. */
export function commentRanges(runs) {
    const out = new Map();
    let at = 0;
    for (const r of runs) {
        const end = at + r.text.length;
        for (const id of cmtIds(r.cmt)) {
            const got = out.get(id);
            if (got)
                got.end = end;
            else
                out.set(id, { start: at, end });
        }
        at = end;
    }
    return out;
}
/** Mark a stretch of text with a comment's id (on top of any comments already there). */
export function markComment(runs, start, end, id) {
    return mapRange(runs, start, end, (r) => ({ ...r, cmt: cmtString([...cmtIds(r.cmt), id]) }));
}
/**
 * Mark many ranges at once, the same as `markComment` for each in turn but in one pass over the
 * runs (a long SI with hundreds of comments took seconds one at a time).
 */
export function markComments(runs, marks) {
    const live = marks.filter((m) => m.end > m.start);
    if (!live.length)
        return rt.normalizeRuns(runs);
    const total = runs.reduce((n, r) => n + r.text.length, 0);
    const starts = [...live].sort((a, b) => a.start - b.start);
    const cuts = [...new Set(live.flatMap((m) => [m.start, m.end]).filter((x) => x > 0 && x < total))].sort((a, b) => a - b);
    const out = [];
    let active = [];
    let next = 0, cut = 0, at = 0;
    for (const r of runs) {
        const end = at + r.text.length;
        let from = at;
        while (from < end) {
            while (cut < cuts.length && cuts[cut] <= from)
                cut++;
            const to = cut < cuts.length && cuts[cut] < end ? cuts[cut] : end;
            while (next < starts.length && starts[next].start <= from) {
                active.push(starts[next]);
                next++;
            }
            active = active.filter((m) => m.end > from);
            const piece = from === at && to === end ? r : { ...r, text: r.text.slice(from - at, to - at) };
            const covered = active.length ? cmtString([...cmtIds(r.cmt), ...active.map((m) => m.id)]) : undefined;
            out.push(active.length ? { ...piece, cmt: covered } : piece);
            from = to;
        }
        at = end;
    }
    return rt.normalizeRuns(out);
}
/** Take a comment's id off the text wherever it is. */
export function unmarkComment(runs, id) {
    return rt.normalizeRuns(runs.map((r) => {
        if (!r.cmt)
            return r;
        const ids = cmtIds(r.cmt).filter((x) => x !== id);
        const { cmt: _, ...rest } = r;
        return ids.length ? { ...rest, cmt: cmtString(ids) } : rest;
    }));
}
/** Change the runs between two offsets, splitting the runs at the ends. */
function mapRange(runs, start, end, fn) {
    const before = rt.sliceRuns(runs, 0, start);
    const mid = rt.sliceRuns(runs, start, end).map(fn);
    const total = runs.reduce((n, r) => n + r.text.length, 0);
    const after = rt.sliceRuns(runs, end, total);
    return rt.normalizeRuns([...before, ...mid, ...after]);
}
/** The next free id for a comment. */
export function nextCommentId(comments) {
    let n = 0;
    for (const k of Object.keys(comments ?? {}))
        n = Math.max(n, Number(k) + 1);
    return n;
}
/** Comments that are on some text, in the order of the text, with where they are. */
export function placedComments(runs, comments) {
    if (!comments)
        return [];
    const out = [];
    for (const [id, r] of commentRanges(runs)) {
        const c = comments[id];
        if (c)
            out.push({ id, ...r, c });
    }
    return out.sort((a, b) => a.start - b.start || a.end - b.end || a.id - b.id);
}
/**
 * What a new comment goes on: the selection, or with nothing selected the word at the caret (as
 * Word does), else the character before it. Null when there is no text to put it on.
 */
export function commentSpan(text, start, end) {
    if (end > start)
        return [start, end];
    const isWord = (ch) => !!ch && /[\p{L}\p{N}_'’-]/u.test(ch);
    let a = start, b = start;
    while (a > 0 && isWord(text[a - 1]))
        a--;
    while (b < text.length && isWord(text[b]))
        b++;
    if (b > a)
        return [a, b];
    if (start > 0 && text[start - 1] !== '\n')
        return [start - 1, start];
    if (start < text.length && text[start] !== '\n')
        return [start, start + 1];
    return null;
}
/** Initials for a name, as Word shows on a comment (Robin Ortiz → RO). */
export function initials(name) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length)
        return '';
    return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : parts.map((p) => p[0]).join('').slice(0, 3).toUpperCase();
}
/** "14 Oct, 21:05" for a date and time (today's show the time only). */
export function shortDate(iso, now = new Date()) {
    const d = new Date(iso);
    if (isNaN(d.getTime()))
        return '';
    const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString())
        return time;
    const day = d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
    return `${day}, ${time}`;
}
/** A slide's comments, copied (for duplicates and the undo history). */
export function copyPinned(list) {
    return (list ?? []).map((c) => ({ ...c, ...(c.replies ? { replies: c.replies.map((r) => ({ ...r })) } : {}) }));
}
