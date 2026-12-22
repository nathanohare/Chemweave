// Tracked changes (Review > Track Changes, as in Word). While tracking is on, text typed or
// pasted is kept marked as inserted, and text deleted stays in place marked as deleted (shown
// struck through) until someone accepts or rejects the change. Each mark says who made the
// change and when. The marks are saved as Word's own (w:ins and w:del), so Word shows them as
// tracked changes too, and Word's come back here the same way.
//
// A mark is stored on the text run as a short string, "ins|Robin|2026-10-14T21:00:00Z", so runs
// with the same mark join up and compare simply.
import * as rt from '../richtext';
import { cleanPara, editParas, fitParas, paraCount } from '../text/paragraphs';
/** The name put on changes made here (Edit ▸ Settings, or asked the first time tracking is turned on). */
let author = '';
export const reviewAuthor = () => author;
export function setReviewAuthor(name) {
    author = name.trim();
}
/** Whether formatting changes are tracked too (Review > Track Changes options; on, as in Word). */
let formatting = true;
export const trackingFormatting = () => formatting;
export function setTrackFormatting(on) {
    formatting = on;
}
/** Now, as Word writes it on a change (to the second, in UTC). */
export const revisionDate = (d = new Date()) => d.toISOString().replace(/\.\d+Z$/, 'Z');
/** A revision as stored on a run. */
export function revText(r) {
    return `${r.kind}|${r.author.replace(/\|/g, '/')}|${r.date}${r.move ? `|${r.move.replace(/\|/g, '/')}` : ''}`;
}
/** A run's revision, or null. */
export function parseRev(s) {
    if (!s)
        return null;
    const [kind, author = '', date = '', move] = s.split('|');
    return kind === 'ins' || kind === 'del' ? { kind, author, date, ...(move ? { move } : {}) } : null;
}
/**
 * The runs a spelling or grammar check reads: without the text tracked as deleted (it is not
 * part of the text any more, so a word replaced reads as the new word alone). `at` is the
 * place in the full text of each character kept, then the full text's length (null: nothing
 * is left out, so places are the same). `skip`: other runs that are no part of the text (ink's anchors).
 */
export function proofedRuns(runs, skip) {
    const out = (r) => (r.rev !== undefined && parseRev(r.rev)?.kind === 'del') || !!skip?.(r);
    if (!runs.some(out))
        return { runs, at: null };
    const kept = [];
    const at = [];
    let pos = 0;
    for (const r of runs) {
        if (!out(r)) {
            kept.push(r);
            for (let i = 0; i < r.text.length; i++)
                at.push(pos + i);
        }
        pos += r.text.length;
    }
    at.push(pos);
    return { runs: kept, at };
}
/** A place [start, end) in the text `proofedRuns` made, as a place in the full text. */
export function proofedPlace(at, start, end) {
    return at ? [at[start], end > start ? at[end - 1] + 1 : at[start]] : [start, end];
}
/**
 * A replacement of [start, end) by `text` that leaves the text tracked as deleted in it as it is: the
 * kept stretches round it are replaced, the first by `text` and the others by nothing (a grammar fix
 * found in the text as it reads, `proofedRuns`, over a word deleted with changes tracked). One edit,
 * as given, when nothing in it is deleted.
 */
export function editsAroundDeleted(runs, start, end, text) {
    const kept = [];
    let at = 0, deleted = false;
    for (const r of runs) {
        const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
        at += r.text.length;
        if (b <= a)
            continue;
        if (parseRev(r.rev)?.kind === 'del') {
            deleted = true;
            continue;
        }
        const last = kept[kept.length - 1];
        if (last && last[1] === a)
            last[1] = b;
        else
            kept.push([a, b]);
    }
    if (!deleted)
        return [{ start, end, text }];
    // (all of it deleted: the new text goes in before it)
    if (!kept.length)
        return [{ start, end: start, text }];
    return kept.map(([a, b], i) => ({ start: a, end: b, text: i === 0 ? text : '' }));
}
/**
 * The edits, with text tracked as deleted inside one left as it is (a fix is found in the text as it
 * reads, without it): only the text round it is replaced, so the deletion stays tracked. Edits with
 * no text (a change of look only) are as given.
 */
export function keepDeleted(runs, edits) {
    return edits.flatMap((e) => (e.text === undefined ? [e] : editsAroundDeleted(runs, e.start, e.end, e.text).map((x, i) => (i === 0 ? { ...e, ...x } : x))));
}
/** What a change is, as a menu or message names it. */
export const changeName = (kind) => (kind === 'ins' ? 'Insertion' : kind === 'del' ? 'Deletion' : 'Formatting change');
export function changesIn(runs) {
    const out = [];
    let at = 0;
    for (const r of runs) {
        const f = parseFmt(r.fmt);
        const v = parseRev(r.rev) ?? (f ? { kind: 'fmt', author: f.author, date: f.date } : null);
        const end = at + r.text.length;
        if (v) {
            const last = out[out.length - 1];
            if (last && last.end === at && last.kind === v.kind && last.author === v.author) {
                last.end = end;
                last.text += r.text;
            }
            else
                out.push({ ...v, start: at, end, text: r.text });
        }
        at = end;
    }
    return out;
}
/** Delete text between two places for real, keeping the paragraphs' styles in step. */
function cut(t, start, end) {
    if (end <= start)
        return t;
    const text = rt.plainText(t.runs);
    return { ...t, runs: rt.replaceRange(t.runs, start, end, []), paras: editParas(t.paras, text, start, end, '') };
}
/** Put runs in at a place for real. */
function put(t, at, runs, paras) {
    const text = rt.plainText(t.runs);
    return { ...t, runs: rt.replaceRange(t.runs, at, at, runs), paras: editParas(t.paras, text, at, at, rt.plainText(runs), paras) };
}
/** The pieces of the text between two places, each with its offset. */
function pieces(runs, start, end) {
    const out = [];
    let at = 0;
    for (const r of runs) {
        const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
        if (b > a)
            out.push({ start: a, end: b, rev: parseRev(r.rev) });
        at += r.text.length;
    }
    return out;
}
/**
 * An edit made while changes are tracked: the text between `start` and `end` is marked deleted
 * (text already inserted while tracking just goes, and text already deleted stays as it was),
 * and `runs` go in after it, marked inserted. Returns the new text, where the caret goes (after
 * what was put in), and how much of the range stayed (as deleted text).
 */
export function trackedReplace(t, start, end, runs, paras, who) {
    t = { ...t, paras: fitParas(t.paras, paraCount(rt.plainText(t.runs))) };
    const ps = pieces(t.runs, start, end);
    // inserted text goes for real (from the end back, so earlier places stay put)
    for (const p of [...ps].reverse())
        if (p.rev?.kind === 'ins')
            t = cut(t, p.start, p.end);
    const kept = ps.filter((p) => p.rev?.kind !== 'ins').reduce((a, p) => a + p.end - p.start, 0);
    // the rest is marked deleted, keeping the marks of text deleted before
    if (kept) {
        const del = revText({ kind: 'del', ...who });
        const n = rt.plainText(t.runs).length;
        const mid = rt.sliceRuns(t.runs, start, start + kept).map((r) => (parseRev(r.rev)?.kind === 'del' ? r : { ...r, rev: del }));
        t = { ...t, runs: rt.normalizeRuns([...rt.sliceRuns(t.runs, 0, start), ...mid, ...rt.sliceRuns(t.runs, start + kept, n)]) };
    }
    const at = start + kept;
    const insert = runs.filter((r) => r.text).map((r) => ({ ...r, rev: revText({ kind: 'ins', ...who }) }));
    if (insert.length)
        t = put(t, at, insert, paras);
    return { t, caret: at + rt.plainText(insert).length, kept };
}
/**
 * trackedReplace for many places at once (sorted, apart, none empty, with no paragraph mark taken out
 * or put in, so the paragraphs stay as they are), in one pass over the text. `text` gives the runs to
 * put in from the ones there. `carets`: for each, trackedReplace's caret.
 */
export function trackedReplaceAll(runs, places, who) {
    const out = [];
    const carets = [];
    let i = 0, at = 0, grown = 0;
    // (the runs up to `end`, the one it falls in cut there)
    let rest;
    const upTo = (end) => {
        const got = [];
        // bounded: each pass finishes a run (the runs run out) or reaches `end`
        while (at < end) {
            const r = rest ?? runs[i];
            if (!r)
                break;
            const n = Math.min(r.text.length, end - at);
            got.push(n === r.text.length ? r : { ...r, text: r.text.slice(0, n) });
            if (n === r.text.length) {
                rest = undefined;
                i++;
            }
            else
                rest = { ...r, text: r.text.slice(n) };
            at += n;
        }
        return got;
    };
    for (const p of places) {
        for (const r of upTo(p.start))
            out.push(r);
        const was = upTo(p.end);
        const got = trackedReplace({ runs: was, paras: [{}] }, 0, p.end - p.start, p.text(was), undefined, who);
        for (const r of got.t.runs)
            out.push(r);
        carets.push(p.start + grown + got.caret);
        grown += got.t.runs.reduce((n, r) => n + r.text.length, 0) - (p.end - p.start);
    }
    for (const r of upTo(Infinity))
        out.push(r);
    return { runs: rt.normalizeRuns(out), carets };
}
/**
 * Accept (or reject) the changes between two places (all of them when not given): accepting
 * keeps inserted text and takes deleted text away; rejecting does the opposite. A change only
 * partly inside the range is decided for the part inside.
 */
export function decide(t, accept, start = 0, end = Infinity) {
    const text = rt.plainText(t.runs);
    const paras = fitParas(t.paras, paraCount(text));
    // formatting changes first (they don't move the text)
    const runs = decideFormatting(t.runs, accept, start, end);
    if (!runs.some((r) => r.rev))
        return { ...t, runs, paras };
    // one walk over the runs: a change kept loses its mark, one decided against goes (deleted text
    // when accepting, inserted text when rejecting); a change only partly inside is cut at the edge
    const lo = Math.max(0, start), hi = Math.min(text.length, end);
    const out = [];
    const gone = [];
    let at = 0;
    for (const r of runs) {
        const len = r.text.length;
        const a = Math.max(lo, at), b = Math.min(hi, at + len);
        const rev = b > a ? parseRev(r.rev) : null;
        if (!rev) {
            out.push(r);
            at += len;
            continue;
        }
        if (a > at)
            out.push({ ...r, text: r.text.slice(0, a - at) });
        if ((rev.kind === 'del') === accept)
            gone.push([a, b]);
        else {
            const { rev: _r, ...rest } = r;
            out.push({ ...rest, text: r.text.slice(a - at, b - at) });
        }
        if (at + len > b)
            out.push({ ...r, text: r.text.slice(b - at) });
        at += len;
    }
    return { ...t, runs: rt.normalizeRuns(out), paras: joinCutParas(paras, text, gone) };
}
/**
 * The paragraphs' styles once the text in each of `gone` (in order, not overlapping) is taken
 * away, as cutting each from the end back does (text/paragraphs.ts editParas): paragraphs that a
 * cut joins take the style of the first, which also takes the index entries and marked citations
 * of the last.
 */
function joinCutParas(paras, text, gone) {
    if (!gone.length)
        return paras;
    // each cut's first and last paragraph, in one walk over the line breaks
    const ends = [];
    let para = 0, nl = text.indexOf('\n');
    const paraOf = (x) => { while (nl >= 0 && nl < x) {
        para++;
        nl = text.indexOf('\n', nl + 1);
    } return para; };
    for (const [a, b] of gone) {
        const pa = paraOf(a);
        ends.push([pa, paraOf(b)]);
    }
    const ps = [...paras];
    for (let i = ends.length - 1; i >= 0; i--) {
        const [a, b] = ends[i];
        if (b <= a)
            continue;
        const base = ps[a], last = ps[b];
        ps[a] = last && (last.marks || last.xe || last.ta) ? cleanPara({ ...base, marks: [...new Set([...(base.marks ?? []), ...(last.marks ?? [])])], xe: [...(base.xe ?? []), ...(last.xe ?? [])], ta: [...(base.ta ?? []), ...(last.ta ?? [])] }) : base;
        for (let q = a + 1; q <= b; q++)
            ps[q] = null;
    }
    return ps.filter((p) => p !== null);
}
/** The formatted headers' and footers' text: the document's own and each section's (as layout shows them, with their marks). */
function hfTexts(t) {
    const out = [];
    const add = (hf) => { for (const b of Object.values(hf?.bodies ?? {}))
        if (b)
            out.push(b); };
    add(t.hf);
    for (const p of t.paras ?? [])
        add(p?.section?.hf);
    return out;
}
/** Every piece of text in a document's objects: each text box's, footnote's and endnote's, and table cell's. */
function innerTexts(t) {
    const out = [];
    for (const o of Object.values(t.objects)) {
        // (footnotes and endnotes are tracked like the text: editNote)
        if ((o.kind === 'textbox' || o.kind === 'note') && o.runs)
            out.push(o);
        else if (o.kind === 'table' && o.table)
            for (const row of o.table.rows)
                out.push(...row);
    }
    return out;
}
/** How many changes the document has, with those in text boxes, notes, table cells, headers and footers. */
export function countChanges(t) {
    return changesIn(t.runs).length + [...innerTexts(t), ...hfTexts(t)].reduce((n, x) => n + changesIn(x.runs).length, 0);
}
/** Accept (or reject) every change in the document, in text boxes, notes, table cells, headers and footers too. */
export function decideEverywhere(t, accept) {
    return everywhere(t, (x) => decide(x, accept));
}
/**
 * Accept the changes a file can't mark, everywhere (as decideEverywhere), and keep the rest as they
 * are: every formatting change, and each inserted or deleted character that `kept(run, character)`
 * says can't be written (RTF marks text as inserted or deleted, but not a paragraph mark or an object).
 * `accepted` says whether any was.
 */
export function acceptUnkept(t, kept) {
    let accepted = false;
    const out = everywhere(t, (x) => {
        let y = x;
        if (y.runs.some((r) => r.fmt)) {
            y = { ...y, runs: decideFormatting(y.runs, true) };
            accepted = true;
        }
        // the places that can't be written, as ranges; decided from the end back, so those before stay where they are
        const ranges = [];
        let at = 0;
        for (const r of y.runs) {
            if (r.rev) {
                for (let k = 0; k < r.text.length; k++) {
                    if (kept(r, r.text[k]))
                        continue;
                    const last = ranges[ranges.length - 1];
                    if (last && last[1] === at + k)
                        last[1]++;
                    else
                        ranges.push([at + k, at + k + 1]);
                }
            }
            at += r.text.length;
        }
        for (let i = ranges.length - 1; i >= 0; i--)
            y = decide(y, true, ranges[i][0], ranges[i][1]);
        if (ranges.length)
            accepted = true;
        return y;
    });
    return { t: out, accepted };
}
/** The document with `f` made of each of its texts that has changes (its text boxes', notes', table cells', headers' and footers'), and of its own text. */
function everywhere(t, f) {
    const inner = (x) => {
        if (!changesIn(x.runs).length)
            return x;
        const d = f({ runs: x.runs, paras: x.paras ?? [] });
        return { ...x, runs: d.runs, ...(x.paras ? { paras: d.paras } : {}) };
    };
    const objects = {};
    for (const [k, o] of Object.entries(t.objects)) {
        if ((o.kind === 'textbox' || o.kind === 'note') && o.runs)
            objects[+k] = inner(o);
        else if (o.kind === 'table' && o.table)
            objects[+k] = { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map(inner)) } };
        else
            objects[+k] = o;
    }
    // headers and footers: the document's own and each section's
    const hfOf = (hf) => {
        if (!hf?.bodies)
            return hf;
        let changed = false;
        const bodies = {};
        for (const [k, b] of Object.entries(hf.bodies)) {
            const nb = b ? inner(b) : b;
            if (nb !== b)
                changed = true;
            bodies[k] = nb;
        }
        return changed ? { ...hf, bodies } : hf;
    };
    const hf = hfOf(t.hf);
    const paras = t.paras?.some((p) => p?.section?.hf?.bodies)
        ? t.paras.map((p) => {
            const sec = p?.section;
            const h = sec?.hf;
            const nh = hfOf(h);
            return nh === h || !sec ? p : { ...p, section: { ...sec, hf: nh } };
        })
        : t.paras;
    return f({ ...t, objects, ...(t.hf ? { hf } : {}), paras });
}
/** Does the document have tracked changes anywhere: its text, text boxes, notes, tables, headers or footers? */
export function hasChangesAnywhere(t) {
    let found = false;
    everywhere(t, (x) => { if (changesIn(x.runs).length)
        found = true; return x; });
    return found;
}
/** The text with every change accepted (as it will read). */
export const accepted = (t) => decide(t, true);
/** Does the text have tracked changes? */
export const hasChanges = (runs) => runs.some((r) => r.rev || r.fmt);
/** Colours for each person's changes (Word's order: the first person red, then blue, green…). */
export const REVIEW_COLOURS = ['#c00000', '#1f5fbf', '#2e7d32', '#8e24aa', '#ef6c00', '#00838f', '#ad1457', '#5d4037'];
/** Each author's colour, in the order they first appear in the text. */
export function authorColours(runs) {
    const out = new Map();
    for (const r of runs) {
        for (const who of [parseRev(r.rev)?.author, parseFmt(r.fmt)?.author]) {
            if (who !== undefined && !out.has(who))
                out.set(who, REVIEW_COLOURS[out.size % REVIEW_COLOURS.length]);
        }
    }
    return out;
}
/** The runs as shown with changes marked: inserted text underlined, deleted text struck through, each in its author's colour. */
export function markedRuns(runs, colours = authorColours(runs)) {
    return runs.map((r) => {
        const v = parseRev(r.rev);
        if (!v) {
            // a formatting change: the text in its author's colour
            const f = parseFmt(r.fmt);
            return f && r.obj === undefined ? { ...r, color: colours.get(f.author) ?? REVIEW_COLOURS[0] } : r;
        }
        const color = colours.get(v.author) ?? REVIEW_COLOURS[0];
        // a figure keeps its own look; its line still shows the change
        if (r.obj !== undefined)
            return r;
        return v.kind === 'ins' ? { ...r, color, underline: true } : { ...r, color, strike: true };
    });
}
/** The style keys a formatting change records (the look, not the text's marks: changes, comments, links, figures, controls). */
const lookOf = (s) => {
    const { rev: _r, fmt: _f, cmt: _c, link: _l, obj: _o, hide: _h, cc: _cc, field: _fi, cite: _ci, ...rest } = s;
    return rt.cleanStyle(rest);
};
/**
 * A run's old look from a formatting change, keeping its marks (changes, comments, links, figures,
 * controls, fields, citations). Language and proofing are part of the look the change recorded, so
 * they go back to what they were, and away when the text had none.
 */
const revertFmt = (r, old) => {
    const marks = { rev: r.rev, cmt: r.cmt, link: r.link, obj: r.obj, cc: r.cc, field: r.field, cite: r.cite };
    return { ...rt.cleanStyle({ ...lookOf(old), ...marks }), text: r.text };
};
export function fmtText(f) {
    return `${f.author.replace(/\|/g, '/')}|${f.date}|${JSON.stringify(lookOf(f.old))}`;
}
export function parseFmt(s) {
    if (!s)
        return null;
    const a = s.indexOf('|'), b = s.indexOf('|', a + 1);
    if (a < 0 || b < 0)
        return null;
    let old = {};
    try {
        old = JSON.parse(s.slice(b + 1));
    }
    catch { /* an unreadable mark: no look before */ }
    return { author: s.slice(0, a), date: s.slice(a + 1, b), old };
}
/**
 * Formatting changed while changes are tracked: the text between `start` and `end` of `after`
 * whose look differs from `before` is marked with who changed it and how it looked (the look
 * before the first change, when it was changed again; no mark when it is back as it was). Text
 * inserted while tracking needs no mark (rejecting takes it away anyway).
 */
export function trackFormatting(before, after, start, end, who) {
    return trackFormattingIn(before, after, [[start, end]], who);
}
/** The same for several places (sorted and apart, as Find gives them), in one pass over the text, not one for each. */
export function trackFormattingIn(before, after, places, who) {
    const cuts = new Set([0]);
    for (const [s, e] of places) {
        cuts.add(s);
        cuts.add(e);
    }
    let at = 0;
    for (const r of before) {
        at += r.text.length;
        cuts.add(at);
    }
    at = 0;
    for (const r of after) {
        at += r.text.length;
        cuts.add(at);
    }
    const n = at;
    const marks = [...cuts].filter((x) => x >= 0 && x <= n).sort((x, y) => x - y);
    const out = [];
    // each stretch between two cuts lies in one run of each, and in one place or none: walk them all once
    let bi = 0, bAt = 0, ai = 0, aAt = 0, pi = 0;
    for (let i = 0; i + 1 < marks.length; i++) {
        const a = marks[i], b = marks[i + 1];
        while (bi < before.length && bAt + before[bi].text.length <= a)
            bAt += before[bi++].text.length;
        while (ai < after.length && aAt + after[ai].text.length <= a)
            aAt += after[ai++].text.length;
        while (pi < places.length && places[pi][1] <= a)
            pi++;
        const inside = pi < places.length && places[pi][0] <= a && b <= places[pi][1];
        const was = bi < before.length ? before[bi] : undefined;
        const here = ai < after.length ? [{ ...after[ai], text: after[ai].text.slice(a - aAt, b - aAt) }] : [];
        for (const r of here) {
            if (!inside || !was || r.obj !== undefined || parseRev(r.rev)?.kind === 'ins') {
                out.push(r);
                continue;
            }
            const { fmt: _f, ...rest } = r;
            const look = lookOf(rt.styleOf(r)), before = lookOf(rt.styleOf(was));
            // (nothing changed here: a change tracked on it before stays its author's)
            if (rt.sameStyle(before, look)) {
                out.push(was.fmt ? { ...rest, fmt: was.fmt } : rest);
                continue;
            }
            const first = parseFmt(was.fmt)?.old ?? before;
            const same = rt.sameStyle(first, look);
            out.push(same ? rest : { ...rest, fmt: fmtText({ ...who, old: first }) });
        }
    }
    return rt.normalizeRuns(out);
}
/** Where characters sit: at most one of these applies. */
const POSITION = ['sub', 'sup', 'formula'];
/**
 * A run of one copy of a text with the tracked formatting change a reviewer made to the same run of
 * another copy (Combine): what they changed, on the look it has here, which is what rejecting puts
 * back. A run holds one formatting change: when it has one already, theirs joins it (rejecting puts
 * back the look before both). The run as it is when theirs changes nothing here.
 */
export function withFormatChange(run, theirs) {
    const f = parseFmt(theirs.fmt), own = parseFmt(run.fmt);
    if (!f || parseRev(run.rev)?.kind === 'ins')
        return run;
    const here = lookOf(rt.styleOf(run));
    const now = lookOf(rt.styleOf(theirs)), was = lookOf(f.old);
    const look = { ...here };
    for (const k of new Set([...Object.keys(now), ...Object.keys(was)]))
        if (now[k] !== was[k])
            look[k] = now[k];
    // (lowered, raised or a formula: only one of them applies, so the one they set takes the place of ours)
    if (POSITION.some((k) => now[k] && now[k] !== was[k]))
        for (const k of POSITION)
            look[k] = now[k];
    if (rt.sameStyle(rt.cleanStyle(look), rt.cleanStyle(here)))
        return run;
    const out = revertFmt(run, look);
    // (theirs undoes ours: as it was before both, so nothing is left to decide)
    if (own && rt.sameStyle(lookOf(own.old), lookOf(rt.styleOf(out))))
        return out;
    return { ...out, fmt: own ? run.fmt : fmtText({ ...f, old: here }) };
}
/** Accept (keep the new look) or reject (put back the old look) the formatting changes between two places. */
export function decideFormatting(runs, accept, start = 0, end = Infinity) {
    if (!runs.some((r) => r.fmt))
        return runs;
    const n = rt.plainText(runs).length;
    const a = Math.max(0, start), b = Math.min(n, end);
    const mid = rt.sliceRuns(runs, a, b).map((r) => {
        const f = parseFmt(r.fmt);
        if (!f)
            return r;
        const { fmt: _f, ...rest } = r;
        if (accept)
            return rest;
        // the marks stay (changes, comments, links, controls, language); the look goes back
        return revertFmt(r, f.old);
    });
    return rt.normalizeRuns([...rt.sliceRuns(runs, 0, a), ...mid, ...rt.sliceRuns(runs, b, n)]);
}
export const ALL_MARKUP = { mode: 'all' };
/** Whether a view leaves a run out: text deleted (or, in Original, inserted) that is not shown marked. */
export function goneInView(r, view) {
    const v = parseRev(r.rev);
    if (!v)
        return false;
    const marked = view.mode === 'all' && view.insDel !== false && !view.hidden?.includes(v.author);
    return !marked && (view.mode === 'original' ? v.kind === 'ins' : v.kind === 'del');
}
/** The runs as a markup view shows them: changes marked, hidden (laid out with no width) or plain. */
export function showChanges(runs, view = ALL_MARKUP, colours = authorColours(runs)) {
    if (view.mode === 'all' && !view.hidden?.length && view.insDel !== false && view.formatting !== false)
        return markedRuns(runs, colours);
    return runs.map((r) => {
        const v = parseRev(r.rev);
        const f = parseFmt(r.fmt);
        if (!v && !f)
            return r;
        let out = r;
        if (view.mode === 'original' && f)
            out = revertFmt(r, f.old);
        if (v) {
            const marked = view.mode === 'all' && view.insDel !== false && !view.hidden?.includes(v.author);
            // the text as it will read (deleted text hidden), or as it was (inserted text hidden)
            const gone = view.mode === 'original' ? v.kind === 'ins' : v.kind === 'del';
            if (marked)
                out = markedRuns([out], colours)[0];
            else if (gone)
                out = { ...out, hide: true };
        }
        if (f && view.mode === 'all' && view.formatting !== false && !view.hidden?.includes(f.author) && !out.hide)
            out = { ...out, color: colours.get(f.author) ?? REVIEW_COLOURS[0] };
        return out;
    });
}
/** Every reviewer with changes in the runs, in the order they first appear. */
export const reviewers = (runs) => [...authorColours(runs).keys()];
/**
 * The text as a markup view shows it (for copying it to other programs): what the view hides
 * taken out, and the paragraphs a hidden paragraph mark joins taking the first one's style, as
 * cutting that text would.
 */
export const shownOnly = (t, view) => cutGone(t, (r) => goneInView(r, view));
/** The same with every text in it (text boxes, notes, table cells, headers and footers), without what the view leaves out (`gone`). */
export const withoutGone = (t, gone) => everywhere(t, (x) => cutGone(x, gone));
function cutGone(t, left) {
    if (!t.runs.some((r) => r.rev))
        return t;
    const text = rt.plainText(t.runs);
    const out = [];
    const gone = [];
    let at = 0;
    for (const r of t.runs) {
        const len = r.text.length;
        if (r.rev && left(r))
            gone.push([at, at + len]);
        else
            out.push(r);
        at += len;
    }
    if (!gone.length)
        return t;
    return { ...t, runs: rt.normalizeRuns(out), paras: joinCutParas(fitParas(t.paras, paraCount(text)), text, gone) };
}
