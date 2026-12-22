// Review > Compare, as in Word: two versions of a document, and a new document showing what
// changed between them as tracked changes (what the revised version took out struck through,
// what it put in underlined), which can then be accepted or rejected one by one.
//
// Review > Combine puts two reviewers' copies of one document together: the changes each
// tracked keep their own names, and anything one of them changed without tracking is marked
// as that reviewer's change too.
//
// The text is compared word by word (or letter by letter), Word's "Show changes at" choice.
// Paragraphs are matched first, so a long document with a few changes compares quickly. A
// structure, picture, table or field counts as one word: one that changed shows as the old one
// deleted and the new one inserted. Changes of formatting alone are not marked: the revised
// version's formatting is kept.
import { hashOf } from '../text/hash';
import * as rt from '../richtext';
import { fitParas, paraCount } from '../text/paragraphs';
import { innerObjects, nextObjectId } from './document';
import { countChanges, decideEverywhere, decideFormatting, parseRev, revText, revisionDate, withFormatChange } from './revisions';
import { forgetShownText, itemsById, joinReferences, sameWorks } from './references';
function cellsOf(t, doc) {
    const out = [];
    let para = 0;
    for (const r of t.runs) {
        const { text, ...style } = r;
        for (const ch of text) {
            // a character outside the first plane is two code units, as everywhere else in the text
            for (let i = 0; i < ch.length; i++)
                out.push({ ch: ch[i], run: style, doc, para });
            if (ch === '\n')
                para++;
        }
    }
    return out;
}
const WORD_CHAR = /[\p{L}\p{N}\p{M}_'’\-]/u;
/** How an object compares: what it is, with citations naming their references by the work each is (`refs`, see refWorks), not by id. */
function objectKeys(t, refs) {
    const out = new Map();
    const open = new Set();
    // (the objects inside a table's cells, a note or a text box are part of it: by what they are, not by their numbers, which differ from one document to the other)
    const keyOf = (id) => {
        const had = out.get(id);
        if (had !== undefined)
            return had;
        const o = t.objects[id];
        if (!o || open.has(id))
            return '';
        open.add(id);
        const plain = o.kind === 'cite' ? { kind: 'cite', refs: o.refs.map((r) => refs.get(r) ?? r) } : o;
        // (each object's keys in one order: a run whose changes were accepted is rebuilt, its keys in another order than the same run never changed)
        // (a text's runs without their tracked changes and comments, joined again: a reviewer's deletion of part of a run splits it, a tracked formatting change gives it another look, and the object is still the same one)
        const key = JSON.stringify(plain, (name, v) => (name === 'rev' || name === 'fmt' || name === 'cmt' ? undefined
            : name === 'runs' && Array.isArray(v) ? rt.normalizeRuns(decideFormatting(v, false).map(({ rev: _r, fmt: _f, cmt: _c, ...r }) => r)) : name === 'obj' && typeof v === 'number' ? `#${keyOf(v)}`
                : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
        open.delete(id);
        // (a long key, a table holding pictures with their data, is stood for by its hash: the keys are compared again and again)
        const short = key.length > 120 ? `#${hashOf(key)}` : key;
        out.set(id, short);
        return short;
    };
    for (const k of Object.keys(t.objects))
        keyOf(Number(k));
    return out;
}
/** How many cells the character starting at cell `i` takes: two for both halves of a pair (a character outside the first plane), else one. */
function charCells(cells, i) {
    const hi = cells[i].ch.charCodeAt(0), lo = cells[i + 1]?.ch.charCodeAt(0) ?? 0;
    return hi >= 0xd800 && hi <= 0xdbff && lo >= 0xdc00 && lo <= 0xdfff ? 2 : 1;
}
/** The character starting at cell `i` (both halves of a pair). */
const charAt = (cells, i) => (charCells(cells, i) === 2 ? cells[i].ch + cells[i + 1].ch : cells[i].ch);
function tokensOf(cells, keys, level) {
    const out = [];
    for (let i = 0; i < cells.length;) {
        const c = cells[i];
        if (c.run.obj !== undefined) {
            out.push({ key: '\u0000' + (keys.get(c.run.obj) ?? ''), start: i, end: i + 1 });
            i++;
            continue;
        }
        // (a character outside the first plane stays whole: kept, deleted or inserted as one)
        let j = i + charCells(cells, i);
        if (level === 'word' && WORD_CHAR.test(charAt(cells, i)))
            while (j < cells.length && cells[j].run.obj === undefined && WORD_CHAR.test(charAt(cells, j)))
                j += charCells(cells, j);
        else if (c.ch === ' ' || c.ch === '\t')
            while (j < cells.length && cells[j].ch === c.ch && cells[j].run.obj === undefined)
                j++;
        out.push({ key: cells.slice(i, j).map((x) => x.ch).join(''), start: i, end: j });
        i = j;
    }
    return out;
}
/**
 * The shortest way from `a` to `b` (Myers' algorithm): each step keeps an item of both, deletes
 * one of `a` or inserts one of `b`. Gives up (everything deleted, then everything inserted)
 * after `limit` differences, so a block rewritten from top to bottom stays quick.
 */
export function diff(a, b, limit = 2000) {
    // the same at the start and end: kept without searching
    let pre = 0;
    while (pre < a.length && pre < b.length && a[pre] === b[pre])
        pre++;
    let post = 0;
    while (post < a.length - pre && post < b.length - pre && a[a.length - 1 - post] === b[b.length - 1 - post])
        post++;
    const A = a.slice(pre, a.length - post), B = b.slice(pre, b.length - post);
    const mid = middle(A, B, limit);
    return [...Array(pre).fill('eq'), ...mid, ...Array(post).fill('eq')];
}
function middle(a, b, limit) {
    const n = a.length, m = b.length;
    if (!n)
        return Array(m).fill('ins');
    if (!m)
        return Array(n).fill('del');
    const max = Math.min(n + m, limit);
    const off = max + 1;
    let v = new Int32Array(2 * max + 3);
    const trace = [];
    let found = -1;
    for (let d = 0; d <= max && found < 0; d++) {
        trace.push(v.slice(off - d - 1, off + d + 2));
        const next = v.slice();
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
            let y = x - k;
            while (x < n && y < m && a[x] === b[y]) {
                x++;
                y++;
            }
            next[off + k] = x;
            if (x >= n && y >= m) {
                found = d;
                break;
            }
        }
        v = next;
    }
    if (found < 0)
        return [...Array(n).fill('del'), ...Array(m).fill('ins')];
    // back from the end through the saved rows
    const ops = [];
    let x = n, y = m;
    for (let d = found; d > 0; d--) {
        const row = trace[d];
        const at = (k) => row[k + d + 1];
        const k = x - y;
        const up = k === -d || (k !== d && at(k - 1) < at(k + 1));
        const pk = up ? k + 1 : k - 1;
        const px = at(pk), py = px - pk;
        while (x > px + (up ? 0 : 1) && y > py + (up ? 1 : 0)) {
            ops.push('eq');
            x--;
            y--;
        }
        ops.push(up ? 'ins' : 'del');
        if (up)
            y--;
        else
            x--;
    }
    while (x > 0 && y > 0) {
        ops.push('eq');
        x--;
        y--;
    }
    return ops.reverse();
}
/** The steps from tokens `a` to tokens `b`: paragraphs that match are kept whole, and the words of the rest compared. */
function tokenDiff(a, b) {
    const paras = (ts) => {
        const out = [];
        let from = 0;
        for (let i = 0; i < ts.length; i++)
            if (ts[i].key === '\n' || i === ts.length - 1) {
                out.push({ key: ts.slice(from, i + 1).map((t) => t.key).join('\u0001'), from, to: i + 1 });
                from = i + 1;
            }
        return out;
    };
    const pa = paras(a), pb = paras(b);
    const top = diff(pa.map((p) => p.key), pb.map((p) => p.key));
    const ops = [];
    let i = 0, j = 0;
    for (let s = 0; s < top.length;) {
        if (top[s] === 'eq') {
            for (let k = pa[i].from; k < pa[i].to; k++)
                ops.push('eq');
            i++;
            j++;
            s++;
            continue;
        }
        // a block of changed paragraphs: its words compared
        const i0 = i, j0 = j;
        while (s < top.length && top[s] !== 'eq') {
            if (top[s] === 'del')
                i++;
            else
                j++;
            s++;
        }
        const ta = a.slice(i0 < pa.length ? pa[i0].from : a.length, i > i0 ? pa[i - 1].to : (i0 < pa.length ? pa[i0].from : a.length));
        const tb = b.slice(j0 < pb.length ? pb[j0].from : b.length, j > j0 ? pb[j - 1].to : (j0 < pb.length ? pb[j0].from : b.length));
        ops.push(...diff(ta.map((t) => t.key), tb.map((t) => t.key)));
    }
    return ops;
}
/** Put the deletions of each changed stretch before its insertions, as Word shows them. */
function tidy(ops) {
    const out = [];
    for (let i = 0; i < ops.length;) {
        if (ops[i] === 'eq') {
            out.push('eq');
            i++;
            continue;
        }
        let d = 0, n = 0;
        while (i < ops.length && ops[i] !== 'eq') {
            if (ops[i] === 'del')
                d++;
            else
                n++;
            i++;
        }
        for (let k = 0; k < d; k++)
            out.push('del');
        for (let k = 0; k < n; k++)
            out.push('ins');
    }
    return out;
}
/** The document with every tracked change (insertions, deletions and formatting) accepted. */
const acceptedText = (t) => (countChanges(t) ? decideEverywhere(t, true) : t);
/**
 * The runs `base` with the tracked insertions, deletions and formatting changes of `other` put on the
 * characters that have none in `base` (the two hold the same characters: they matched but for their tracked changes).
 * The same array when nothing is taken, or when they don't line up.
 */
function runsWithTracked(base, other) {
    if (!other.some((r) => r.rev || r.fmt))
        return base;
    const marks = [];
    for (const r of other)
        for (let i = 0; i < r.text.length; i++)
            marks.push(r);
    if (marks.length !== base.reduce((n, r) => n + r.text.length, 0))
        return base;
    let at = 0, any = false;
    const out = [];
    for (const r of base) {
        for (let i = 0; i < r.text.length; i++) {
            // step through the other's marks for every character, also those the base already marks
            const m = marks[at++];
            const rev = r.rev ?? m.rev;
            const looked = withFormatChange(r, m);
            if (rev !== r.rev || looked !== r)
                any = true;
            out.push({ ...looked, text: r.text[i], ...(rev ? { rev } : {}) });
        }
    }
    return any ? rt.normalizeRuns(out) : base;
}
/** An object of the base with the other's tracked changes inside it (see runsWithTracked); the same object when there are none to take. */
function withTrackedFrom(base, other) {
    if ((base.kind === 'note' || base.kind === 'textbox') && other.kind === base.kind) {
        const runs = runsWithTracked(base.runs, other.runs);
        return runs === base.runs ? base : { ...base, runs };
    }
    if (base.kind === 'table' && other.kind === 'table') {
        let any = false;
        const rows = base.table.rows.map((row, i) => row.map((cell, j) => {
            const o = other.table.rows[i]?.[j];
            const runs = o ? runsWithTracked(cell.runs, o.runs) : cell.runs;
            if (runs === cell.runs)
                return cell;
            any = true;
            return { ...cell, runs };
        }));
        return any ? { ...base, table: { ...base.table, rows } } : base;
    }
    return base;
}
/**
 * The matched cross-references (by their token in `ta`) whose caption is not matched but replaced or
 * moved, so deleted in one place and inserted in another: one reference can't follow both, so it is
 * replaced too, and accepting or rejecting everything leaves it with its caption. `inner`: those
 * inside a matched table, note or text box, by their ids in the two documents.
 */
function refsApart(ops, a, b) {
    const top = new Set();
    const lost = new Set(), made = new Set();
    const add = (set, t, id) => {
        const stack = id === undefined ? [] : [id];
        while (stack.length) {
            const x = stack.pop();
            if (set.has(x))
                continue;
            set.add(x);
            if (t.objects[x])
                stack.push(...innerObjects(t.objects[x]));
        }
    };
    const idAt = (d, k) => d.cells[d.tokens[k].start].run.obj;
    const refs = [];
    const seen = new Set();
    // (a matched pair of objects, and what each holds, in the same order; `k`: the token of one in the main text, -1 for one inside another)
    const matched = (x0, y0, k0) => {
        const stack = [[x0, y0, k0]];
        while (stack.length) {
            const [x, y, k] = stack.pop();
            const p = a.t.objects[x], q = b.t.objects[y];
            if (!p || !q || seen.has(x))
                continue;
            seen.add(x);
            if (p.kind === 'ref' && q.kind === 'ref') {
                refs.push({ k, ids: [x, y], from: p.target, to: q.target });
                continue;
            }
            const ip = innerObjects(p), iq = innerObjects(q);
            if (ip.length === iq.length)
                ip.forEach((id, n) => stack.push([id, iq[n], -1]));
        }
    };
    let i = 0, j = 0;
    for (const op of ops) {
        if (op === 'del')
            add(lost, a.t, idAt(a, i++));
        else if (op === 'ins')
            add(made, b.t, idAt(b, j++));
        else {
            const x = idAt(a, i), y = idAt(b, j);
            if (x !== undefined && y !== undefined)
                matched(x, y, i);
            i++;
            j++;
        }
    }
    const inner = [];
    for (const r of refs)
        if (lost.has(r.from) && made.has(r.to)) {
            if (r.k >= 0)
                top.add(r.k);
            else
                inner.push(r.ids);
        }
    return { top, inner };
}
/** Builds the result: characters from either document, objects from the other copied in with new ids. */
class Builder {
    other;
    refMap;
    baseDoc;
    cells = [];
    objects;
    next;
    copied = new Map();
    /** The other document's objects that matched one of the base's (the base's kept in their place). */
    matched = new Map();
    /** The other document's cross-references inside matched objects that are replaced (see refsApart), and the marks for the base's and the other's. */
    apart = null;
    constructor(base, other, refMap, baseDoc) {
        this.other = other;
        this.refMap = refMap;
        this.baseDoc = baseDoc;
        this.objects = { ...base.objects };
        this.next = nextObjectId(base);
    }
    /** A character, marked as inserted or deleted (or with its own mark when `rev` is null). */
    push(c, rev) {
        let run = c.run;
        if (rev !== null)
            run = { ...run, rev };
        if (c.doc !== this.baseDoc) {
            // the other document's comments aren't brought over
            if (run.cmt) {
                const { cmt: _c, ...r } = run;
                run = r;
            }
            if (run.obj !== undefined)
                run = { ...run, obj: this.copy(run.obj) };
        }
        if (!run.rev) {
            const { rev: _r, ...r } = run;
            run = r;
        }
        this.cells.push({ ...c, run });
    }
    /** Cells of the two documents that matched: an object of the other's that matched stands for the base's one. */
    pair(a, b) {
        const [o, base] = a.doc === this.baseDoc ? [b, a] : [a, b];
        if (o.run.obj !== undefined && base.run.obj !== undefined)
            this.pairIds(o.run.obj, base.run.obj);
    }
    /** The other's object `oid` matched the base's `bid`, and so did what each holds, in order (a caption in a matched table or text box). */
    pairIds(oid, bid) {
        if (this.matched.has(oid))
            return;
        this.matched.set(oid, bid);
        const a = this.other.objects[oid], b = this.objects[bid];
        if (!a || !b)
            return;
        // (they match but for tracked changes: the other's tracked changes inside, a reviewer's deletion in a table cell, note or text box, are kept)
        const merged = withTrackedFrom(b, a);
        if (merged !== b)
            this.objects[bid] = merged;
        const ia = innerObjects(a), ib = innerObjects(b);
        if (ia.length === ib.length)
            ia.forEach((x, i) => { if (!this.replaceInside(bid, ib[i], x))
                this.pairIds(x, ib[i]); });
    }
    /**
     * The cross-reference `ref` inside the base's object `holder` replaced by the other's `oid`, when it is one of
     * `apart`: one marked deleted, then one inserted. False when it is not, or already has a tracked change there.
     */
    replaceInside(holder, ref, oid) {
        const mark = this.apart, o = this.objects[holder];
        if (!mark?.ids.has(oid) || !o)
            return false;
        let done = false;
        const split = (runs) => {
            if (done || !runs.some((r) => r.obj === ref && !r.rev))
                return runs;
            done = true;
            return runs.flatMap((r) => {
                if (r.obj !== ref || r.rev)
                    return [r];
                const base = { ...r, rev: mark.base }, other = { ...r, obj: this.copy(oid), rev: mark.other };
                return this.baseDoc === 0 ? [base, other] : [other, base];
            });
        };
        const next = o.kind === 'table' ? { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map((cell) => { const runs = split(cell.runs); return runs === cell.runs ? cell : { ...cell, runs }; })) } }
            : o.kind === 'note' || o.kind === 'textbox' ? { ...o, runs: split(o.runs) } : o;
        if (done)
            this.objects[holder] = next;
        return done;
    }
    /** The other document's object `id` as one of the result's (with what it holds). */
    copy(id) {
        const had = this.copied.get(id);
        if (had !== undefined)
            return had;
        const o = this.other.objects[id];
        const nid = this.next++;
        this.copied.set(id, nid);
        if (!o)
            return nid;
        let c = structuredClone(o);
        if (c.kind === 'cite')
            c = { ...c, refs: c.refs.map((r) => this.refMap.get(r) ?? r), ...(c.live ? { live: { ...c.live, ...itemsById(c.live, this.refMap) } } : {}) };
        if (c.kind === 'table') {
            for (const inner of innerObjects(o))
                this.copy(inner);
            c = { ...c, table: { ...c.table, rows: c.table.rows.map((row) => row.map((cell) => ({ ...cell, runs: cell.runs.map((r) => (r.obj !== undefined ? { ...r, obj: this.copied.get(r.obj) ?? r.obj } : r)) }))) } };
        }
        if (c.kind === 'note' || c.kind === 'textbox') {
            for (const inner of innerObjects(o))
                this.copy(inner);
            c = { ...c, runs: c.runs.map((r) => (r.obj !== undefined ? { ...r, obj: this.copied.get(r.obj) ?? r.obj } : r)) };
        }
        this.objects[nid] = c;
        return nid;
    }
    /** The runs and paragraphs: each paragraph takes the settings of the paragraph its end came from. */
    text(docs, lastPara) {
        // cross-references brought over follow their caption: its copy, or the base's caption it matched
        for (const [was, nid] of this.copied) {
            const o = this.objects[nid];
            if (o?.kind !== 'ref' || this.other.objects[was]?.kind !== 'ref')
                continue;
            const to = this.copied.get(o.target) ?? this.matched.get(o.target);
            this.objects[nid] = { ...o, target: to ?? -1 };
        }
        const runs = rt.normalizeRuns(this.cells.map((c) => ({ ...c.run, text: c.ch })));
        const paras = [];
        for (const c of this.cells)
            if (c.ch === '\n' && c.run.obj === undefined)
                paras.push({ ...(docs[c.doc].paras[c.para] ?? {}) });
        paras.push({ ...lastPara });
        return { runs, paras: fitParas(paras, paraCount(rt.plainText(runs))) };
    }
}
/** Which work each of a document's references is, among the joined list's (`works`, from sameWorks; `map`: its ids to that list's), so both documents' citations are told apart as joinReferences does. */
function refWorks(t, works, map) {
    // (marked, so as not to match the bare id of a reference that is in no list)
    return new Map((t.references ?? []).map((r) => { const id = map?.get(r.id) ?? r.id; return [r.id, `work:${works.get(id) ?? id}`]; }));
}
/**
 * Review > Compare: the revised document, with what changed since the original marked as
 * tracked changes by `author`. Both are compared as they read with their own tracked changes
 * accepted. Gives the new document and how many changes were found.
 */
export function compareDocuments(original, revised, opts) {
    const level = opts.level ?? 'word';
    const B = acceptedText(revised);
    const { refs, map } = joinReferences(B.references ?? [], original.references ?? [], true);
    // (the original's citations and bibliographies brought over no longer show a reference manager's
    // kept text of a reference the revised copy changed: the result has the revised copy's details)
    // (compared as they are, so a bibliography both show alike still matches)
    const A0 = acceptedText(original), A = forgetShownText(A0, refs);
    const ca = cellsOf(A0, 0), cb = cellsOf(B, 1);
    const works = sameWorks(refs);
    const ta = tokensOf(ca, objectKeys(A0, refWorks(A0, works, map)), level), tb = tokensOf(cb, objectKeys(B, refWorks(B, works)), level);
    const ops = tidy(tokenDiff(ta, tb));
    const apart = refsApart(ops, { t: A0, cells: ca, tokens: ta }, { t: B, cells: cb, tokens: tb });
    const out = new Builder(B, A, map, 1);
    const who = { author: opts.author, date: opts.date ?? revisionDate() };
    const ins = revText({ kind: 'ins', ...who }), del = revText({ kind: 'del', ...who });
    out.apart = { ids: new Set(apart.inner.map(([x]) => x)), base: ins, other: del };
    let i = 0, j = 0;
    for (const op of ops) {
        if (op === 'eq' && apart.top.has(i)) {
            out.push(ca[ta[i++].start], del);
            out.push(cb[tb[j++].start], ins);
        }
        else if (op === 'eq') {
            const t = tb[j++], u = ta[i++];
            for (let k = t.start; k < t.end; k++) {
                out.push(cb[k], undefined);
                if (ca[u.start + k - t.start])
                    out.pair(ca[u.start + k - t.start], cb[k]);
            }
        }
        else if (op === 'del') {
            const t = ta[i++];
            for (let k = t.start; k < t.end; k++)
                out.push(ca[k], del);
        }
        else {
            const t = tb[j++];
            for (let k = t.start; k < t.end; k++)
                out.push(cb[k], ins);
        }
    }
    const { runs, paras } = out.text([A, B], B.paras[B.paras.length - 1] ?? {});
    const doc = { ...B, runs, paras, objects: out.objects, track: undefined };
    if (refs.length)
        doc.references = refs;
    return { doc, changes: countChanges(doc) };
}
function slotsOf(cells) {
    const base = [];
    const gaps = [[]];
    for (const c of cells) {
        if (parseRev(c.run.rev)?.kind === 'ins')
            gaps[gaps.length - 1].push(c);
        else {
            base.push(c);
            gaps.push([]);
        }
    }
    return { base, gaps };
}
/** What a stretch of insertions is, an object by what it is (two reviewers' different figures put in the same place are two insertions). */
const gapText = (g, keys) => g.map((c) => (c.run.obj !== undefined ? '\u0000' + (keys[c.doc].get(c.run.obj) ?? '') : c.ch)).join('');
/**
 * Review > Combine: the original with its tracked changes, and the revised copy's put in with
 * theirs. The revised copy's changes made without tracking are marked as `author`'s. Gives the
 * new document, how many changes it has, and the original's reference titles kept where the
 * revised copy has another for the same reference (the list of references isn't tracked).
 */
export function combineDocuments(original, revised0, opts) {
    const level = opts.level ?? 'word';
    const { refs, map } = joinReferences(original.references ?? [], revised0.references ?? [], true);
    // (as in Compare: the revised copy's citations brought over don't show a reference manager's kept
    // text of a reference the original has other details for)
    const revised = forgetShownText(revised0, refs);
    const ca = cellsOf(original, 0), cb = cellsOf(revised0, 1);
    const so = slotsOf(ca), sr = slotsOf(cb);
    const works = sameWorks(refs);
    const keys = [objectKeys(original, refWorks(original, works)), objectKeys(revised0, refWorks(revised0, works, map))];
    const ta = tokensOf(so.base, keys[0], level), tb = tokensOf(sr.base, keys[1], level);
    const ops = tidy(tokenDiff(ta, tb));
    const apart = refsApart(ops, { t: original, cells: so.base, tokens: ta }, { t: revised0, cells: sr.base, tokens: tb });
    const out = new Builder(original, revised, map, 0);
    const who = { author: opts.author, date: opts.date ?? revisionDate() };
    const ins = revText({ kind: 'ins', ...who }), del = revText({ kind: 'del', ...who });
    out.apart = { ids: new Set(apart.inner.map(([, y]) => y)), base: del, other: ins };
    const isDel = (c) => parseRev(c.run.rev)?.kind === 'del';
    // what each copy inserted before a base character: both, unless they inserted the same
    const gaps = (go, gr) => {
        for (const c of go ?? [])
            out.push(c, null);
        if (gr && (!go || gapText(gr, keys) !== gapText(go, keys)))
            for (const c of gr)
                out.push(c, null);
        // (the same inserted by both: the revised copy's objects are the original's)
        else if (gr && go)
            go.forEach((c, i) => { if (gr[i])
                out.pair(c, gr[i]); });
    };
    let i = 0, j = 0;
    for (const op of ops) {
        if (op === 'eq') {
            const split = apart.top.has(i);
            const t = ta[i++], u = tb[j++];
            for (let k = 0; k < t.end - t.start; k++) {
                const co = so.base[t.start + k], cr = sr.base[u.start + k];
                const replaced = split && !isDel(co) && !isDel(cr);
                if (cr && !replaced)
                    out.pair(co, cr);
                gaps(so.gaps[t.start + k], sr.gaps[u.start + k]);
                if (replaced) {
                    out.push(co, del);
                    out.push(cr, ins);
                    continue;
                }
                // (formatted with changes tracked in the revised copy: its reviewer's change too)
                const c = cr?.run.fmt ? { ...co, run: withFormatChange(co.run, cr.run) } : co;
                // deleted by either: the original's mark first
                out.push(c, isDel(co) || !isDel(cr) ? null : cr.run.rev);
            }
        }
        else if (op === 'del') {
            // taken out of the revised copy without tracking: deleted by its reviewer
            const t = ta[i++];
            for (let k = t.start; k < t.end; k++) {
                gaps(so.gaps[k], null);
                out.push(so.base[k], isDel(so.base[k]) ? null : del);
            }
        }
        else {
            // put in without tracking: inserted by its reviewer (gone again if they then deleted it)
            const u = tb[j++];
            for (let k = u.start; k < u.end; k++) {
                gaps(null, sr.gaps[k]);
                if (!isDel(sr.base[k]))
                    out.push(sr.base[k], ins);
            }
        }
    }
    gaps(so.gaps[so.base.length], sr.gaps[sr.base.length]);
    const { runs, paras } = out.text([original, revised], original.paras[original.paras.length - 1] ?? {});
    const doc = { ...original, runs, paras, objects: out.objects };
    if (refs.length)
        doc.references = refs;
    const titles = new Map((original.references ?? []).map((r) => [r.id, r.title.trim()]));
    // (each once: the revised copy may list one work twice)
    const titlesKept = [...new Set((revised0.references ?? []).flatMap((r) => { const kept = titles.get(map.get(r.id) ?? ''); return kept && r.title.trim() && kept !== r.title.trim() ? [kept] : []; }))];
    return { doc, changes: countChanges(doc), titlesKept };
}
