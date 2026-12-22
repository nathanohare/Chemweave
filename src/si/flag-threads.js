// What Chemweave adds to SI Assistant's flags (compound.json "flags": {field: {comment, by, at}}):
// replies, @mentions, resolving and flags on a section's heading, kept in a file of Chemweave's own
// in the project folder so SI Assistant's files stay as SI Assistant writes them:
//
//   chemweave-flags.json: {"version": 1,
//     "threads": {<anchor>: {"replies": [{"text", "by", "at"}], "resolved": {"by", "at", "flag": {comment, by, at, flag?}}}},
//     "notes": {<anchor>: {"comment", "by", "at", "flag": false (a comment only; absent: a flag)}}}
//
// Anchors: "c:<compound id>/<field>" is SI Assistant's own flag on a field (in compound.json);
// "s:<section id>/<id>" a flag or comment on a section's heading, and "n:<compound id>/<field>/<id>"
// one more on a compound's field (a comment left in the Live Preview), kept here only, as SI
// Assistant has neither. A resolved SI Assistant flag is taken out of compound.json (so SI
// Assistant's warnings clear too) and kept here with who resolved it; reopening puts it back.
// Deleting a flag deletes its thread too.
export const FLAGS_FILE = 'chemweave-flags.json';
const VERSION = 1;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
/** Where a flag is: a compound's field, or a flag on a section's heading. */
export const compoundAnchor = (compound, field) => `c:${compound}/${field}`;
export const sectionAnchor = (section, id) => `s:${section}/${id}`;
export const noteAnchor = (compound, field, id) => `n:${compound}/${field}/${id}`;
export function parseAnchor(a) {
    let m = /^c:([^/]+)\/([^/]+)$/.exec(a);
    if (m)
        return { kind: 'compound', id: m[1], field: m[2] };
    m = /^s:([^/]+)\/([^/]+)$/.exec(a);
    if (m)
        return { kind: 'section', id: m[1], note: m[2] };
    m = /^n:([^/]+)\/([^/]+)\/([^/]+)$/.exec(a);
    if (m)
        return { kind: 'note', id: m[1], field: m[2], note: m[3] };
    return null;
}
export const emptyFlagFile = () => ({ threads: {}, notes: {} });
export function flagRecord(v) {
    if (!isObj(v))
        return null;
    return { comment: str(v.comment), by: str(v.by), at: str(v.at), ...(v.flag === false ? { flag: false } : {}) };
}
function note(v) {
    if (!isObj(v) || !str(v.text).trim())
        return null;
    return { text: str(v.text), by: str(v.by), at: str(v.at) };
}
/** The file as read; null when it is there but can't be read (it is then never written over). */
export function parseFlagFile(raw) {
    if (raw === null || raw === undefined || !raw.trim())
        return emptyFlagFile();
    let j;
    try {
        j = JSON.parse(raw);
    }
    catch {
        return null;
    }
    if (!isObj(j))
        return null;
    // (written by a newer Chemweave: shown as far as it goes, never written over)
    if (typeof j.version === 'number' && j.version > VERSION)
        return null;
    const out = emptyFlagFile();
    if (isObj(j.threads)) {
        for (const [a, t] of Object.entries(j.threads)) {
            if (!parseAnchor(a) || !isObj(t))
                continue;
            const replies = Array.isArray(t.replies) ? t.replies.map(note).filter((n) => !!n) : [];
            const r = isObj(t.resolved) ? t.resolved : null;
            const flag = r ? flagRecord(r.flag) : null;
            const thread = { replies };
            if (r && flag)
                thread.resolved = { by: str(r.by), at: str(r.at), flag };
            if (thread.replies.length || thread.resolved)
                out.threads[a] = thread;
        }
    }
    if (isObj(j.notes)) {
        for (const [a, v] of Object.entries(j.notes)) {
            const at = parseAnchor(a);
            const r = flagRecord(v);
            if (at && at.kind !== 'compound' && r)
                out.notes[a] = r;
        }
    }
    return out;
}
export function flagFileJson(f) {
    // (empty threads aren't kept)
    const threads = Object.fromEntries(Object.entries(f.threads).filter(([, t]) => t.replies.length || t.resolved));
    return JSON.stringify({ version: VERSION, threads, notes: f.notes }, null, 2) + '\n';
}
let counter = 0;
export const newFlagId = () => `f-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** The thread of a flag, made when missing. */
export function threadOf(f, anchor) {
    return f.threads[anchor] ?? (f.threads[anchor] = { replies: [] });
}
/**
 * The people a text mentions: each "@" followed by one of `people`' names (the longest that
 * fits, so "@Alex Example" is Alex Example, not someone called Alex), in the order mentioned.
 */
export function mentionsIn(text, people) {
    const names = [...new Set(people.map((p) => p.trim()).filter(Boolean))];
    const out = [];
    for (const [a, b] of mentionRanges(text, names)) {
        const who = names.find((n) => n.toLowerCase() === text.slice(a + 1, b).toLowerCase());
        if (who && !out.includes(who))
            out.push(who);
    }
    return out;
}
/** Where the mentions are in a text: [start, end) of each "@Name", for showing them. */
export function mentionRanges(text, people) {
    const names = [...new Set(people.map((p) => p.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);
    const out = [];
    let last = 0;
    for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
        // (not an e-mail address, nor inside a mention already found)
        if (i < last || (i > 0 && /[\p{L}\p{N}_.]/u.test(text[i - 1])))
            continue;
        const rest = text.slice(i + 1).toLowerCase();
        const who = names.find((n) => rest.startsWith(n.toLowerCase()) && !/[\p{L}\p{N}]/u.test(rest[n.length] ?? ''));
        if (who) {
            out.push([i, i + 1 + who.length]);
            last = i + 1 + who.length;
        }
    }
    return out;
}
