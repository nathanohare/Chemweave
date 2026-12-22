// Comments in a document, shown as Word shows them: the words a comment is on shaded, and its
// card in a column beside the page at the height of those words. Review > New Comment puts one on
// the selection (or the word at the caret); the cards reply, resolve, edit and delete. Every
// change is a step of the document's Undo.
import { commentSpan, markComment, nextCommentId, placedComments, unmarkComment, withNoteRuns } from '../document/comments';
import { reviewAuthor, revisionDate } from '../document/revisions';
import { plainText } from '../richtext';
import { stackCards, threadCard } from './comment-cards';
/** A marker's width in pixels (the room kept beside the pages in a narrow pane). */
const MARKER = 30;
/** The column's width in pixels (room kept beside the pages while comments show). */
const COLUMN = 280;
/**
 * How much of a card fixed on the window (an original picture's) is cut off at the top and bottom
 * so it shows only over the document's pane, never over the ribbon or the status bar when the page
 * is scrolled; null when none of it is in the pane (it is hidden then).
 */
export function clipToPane(top, height, pane) {
    if (top >= pane.bottom || top + height <= pane.top)
        return null;
    return { top: Math.max(0, pane.top - top), bottom: Math.max(0, top + height - pane.bottom) };
}
export class DocComments {
    view;
    h;
    /** Review > Show Comments. */
    shown = true;
    /** The comment being looked at (its words shaded more strongly, its card to the front). */
    active = null;
    /** The comment whose text is open for typing (a new one). */
    editing = null;
    layer;
    built = null;
    cards = new Map();
    /** How far down each stretch of commented text starts in this layout: worked out once, not at every scroll (each looks through all the lines). */
    tops = { lay: null, y: new Map() };
    /** The other cards in the column (set by the original pictures beside figures). */
    extras = () => [];
    constructor(host, view, h) {
        this.view = view;
        this.h = h;
        this.layer = document.createElement('div');
        this.layer.className = 'doc-comments';
        host.append(this.layer);
        // (in a narrow pane, a click on the page puts the open card back to its marker)
        host.addEventListener('pointerdown', (e) => {
            if (this.active === null || this.editing !== null || !this.h.narrow?.() || this.layer.contains(e.target))
                return;
            this.active = null;
            this.update();
        }, true);
    }
    get file() {
        return this.h.file();
    }
    /** The comments on some text, in the order of the text. */
    placed() {
        const f = this.file;
        return f ? placedComments(f.t.runs, f.t.comments) : [];
    }
    /** The shading the page draws for comments. */
    shading() {
        if (!this.shown)
            return [];
        return this.placed().map((p) => ({ start: p.start, end: p.end, active: p.id === this.active }));
    }
    /** The caret moved: the comment it is in becomes the one looked at (the innermost, if they overlap). */
    followCaret() {
        const f = this.file;
        if (!f || f.box || this.editing !== null)
            return;
        const at = f.ed.start;
        const cur = this.active !== null ? this.placed().find((p) => p.id === this.active) : undefined;
        if (cur && cur.start <= at && f.ed.end <= cur.end)
            return;
        const inside = this.placed().filter((p) => p.start <= at && at <= p.end && (f.ed.end <= p.end));
        inside.sort((a, b) => (a.end - a.start) - (b.end - b.start));
        const next = inside[0]?.id ?? null;
        if (next !== this.active)
            this.active = next;
    }
    /** Show the cards (rebuilt when the comments changed, else only moved to follow the page). */
    update() {
        const f = this.file;
        const list = f && this.shown ? this.placed() : [];
        const extra = f ? this.extras() : [];
        const narrow = !!this.h.narrow?.();
        const gutter = list.length || extra.length ? Math.max(narrow ? MARKER : COLUMN, ...extra.map((e) => e.width + 24)) : 0;
        if (gutter !== this.view.gutter) {
            this.view.gutter = gutter;
            this.view.sizeSpace();
            // when the page and the comments don't both fit, zoom out so they do (as Word does)
            if (gutter && this.view.overflows()) {
                if (this.view.sideways)
                    this.view.fitPages();
                else
                    this.view.fitWidth();
            }
            this.view.redraw();
        }
        this.layer.hidden = !list.length;
        if (!f || !list.length) {
            this.layer.replaceChildren();
            this.cards.clear();
            this.built = null;
            if (extra.length)
                this.place([], extra);
            return;
        }
        const b = this.built;
        // (rebuilt only when the comments themselves changed, not for each change of the text: a reply
        // being typed in a card stays while the page is laid out again)
        const sig = JSON.stringify(list.map((p) => [p.id, p.c, this.h.card?.(p.id)?.label ?? '']));
        if (!b || b.sig !== sig || b.active !== this.active || b.editing !== this.editing || b.shown !== this.shown || b.narrow !== narrow) {
            this.layer.replaceChildren();
            this.cards.clear();
            for (const p of list) {
                const own = this.h.card?.(p.id) ?? null;
                if (narrow && p.id !== this.active && p.id !== this.editing) {
                    // (a marker: its card opens over the page's edge when clicked)
                    const m = document.createElement('button');
                    m.type = 'button';
                    m.className = `cmt-marker${p.c.done ? ' done' : ''}${own?.cls ? ` ${own.cls}` : ''}`;
                    const first = p.c.text.replace(/\s+/g, ' ').trim();
                    m.title = `${own?.label ? `${own.label}: ` : ''}${first.length > 80 ? `${first.slice(0, 79)}…` : first}${p.c.replies?.length ? ` (${p.c.replies.length} ${p.c.replies.length === 1 ? 'reply' : 'replies'})` : ''}`;
                    m.setAttribute('aria-label', m.title);
                    m.textContent = p.c.replies?.length ? String(p.c.replies.length + 1) : '';
                    m.addEventListener('mousedown', (e) => e.preventDefault());
                    m.addEventListener('click', () => (this.h.actions?.(p.id) ?? this.actions(p.id)).focus());
                    this.cards.set(p.id, m);
                    this.layer.append(m);
                    continue;
                }
                const card = threadCard(p.c, { active: p.id === this.active, editing: p.id === this.editing, actions: this.h.actions?.(p.id) ?? this.actions(p.id), rich: own?.rich ?? true, ...(own?.label ? { label: own.label } : {}), ...(own?.cls ? { cls: own.cls } : {}), ...(own?.people ? { people: own.people } : {}) });
                this.cards.set(p.id, card);
                this.layer.append(card);
            }
            this.built = { sig, active: this.active, editing: this.editing, shown: this.shown, narrow };
        }
        this.place(list, extra);
    }
    /** Put each card beside its words: beside the page they are on, when pages sit side by side. */
    place(list = this.placed(), extra = this.file ? this.extras() : []) {
        if (!this.cards.size && !extra.length)
            return;
        // (the pane made wider or narrower than a column of cards needs: shown the other way)
        const narrow = !!this.h.narrow?.();
        if (this.built && this.built.narrow !== narrow) {
            this.update();
            return;
        }
        const host = this.layer.parentElement.getBoundingClientRect();
        this.layer.style.left = '0';
        this.layer.style.width = `${host.width}px`;
        const columns = new Map();
        const add = (card, y, active) => {
            const page = this.view.pageIndexAt(y);
            card.hidden = !this.view.pageShown(page);
            if (card.hidden)
                return;
            let col = columns.get(page);
            if (!col)
                columns.set(page, col = { left: this.view.toScreen(this.view.pageWidth(), y).x + 14, want: [], heights: [], cards: [], active: -1 });
            col.want.push(this.view.toScreen(0, y).y);
            col.heights.push(card.offsetHeight);
            if (active)
                col.active = col.cards.length;
            col.cards.push(card);
        };
        const lay = this.view.file?.layout() ?? null;
        if (this.tops.lay !== lay)
            this.tops = { lay, y: new Map() };
        for (const p of list) {
            const card = this.cards.get(p.id);
            if (!card)
                continue;
            const key = `${p.start},${p.end}`;
            let y = this.tops.y.get(key);
            if (y === undefined)
                this.tops.y.set(key, y = this.view.rangeRects(p.start, p.end)[0]?.y1 ?? 0);
            add(card, y, p.id === this.active);
        }
        const extras = new Set();
        for (const e of extra) {
            extras.add(e.el);
            add(e.el, e.y, false);
        }
        // pages one under another share one column
        const merged = new Map();
        for (const col of columns.values()) {
            const key = Math.round(col.left);
            const m = merged.get(key);
            if (!m) {
                merged.set(key, col);
                continue;
            }
            if (col.active >= 0)
                m.active = m.cards.length + col.active;
            m.want.push(...col.want);
            m.heights.push(...col.heights);
            m.cards.push(...col.cards);
        }
        // (each column in order down the page: comments in their words' order, the others among them)
        for (const col of merged.values()) {
            const order = col.want.map((_, i) => i).sort((a, b) => col.want[a] - col.want[b] || a - b);
            const tops = stackCards(order.map((i) => col.want[i]), order.map((i) => col.heights[i]), Math.max(0, order.indexOf(col.active)));
            order.forEach((i, k) => {
                const c = col.cards[i];
                if (extras.has(c)) {
                    // (fixed on the page, over the drawing layer: placed in the window's pixels)
                    c.style.top = '0px';
                    c.style.translate = `0 ${host.top + tops[k]}px`;
                    c.style.left = `${host.left + col.left}px`;
                    // (cut to the pane: scrolled up or down, it does not lie over the ribbon or the status bar)
                    const cut = clipToPane(host.top + tops[k], col.heights[i], host);
                    c.hidden = !cut;
                    c.style.clipPath = cut && (cut.top || cut.bottom) ? `inset(${cut.top}px 0 ${cut.bottom}px 0)` : '';
                    return;
                }
                // (moved by translate, not top, so a card gliding to its place never lays the page out again: S92)
                c.style.top = '0px';
                // (a card placed for the first time appears where it goes; only a move glides)
                const first = !c.style.translate;
                if (first)
                    c.style.transition = 'none';
                c.style.translate = `0 ${tops[k]}px`;
                if (first) {
                    void c.offsetWidth;
                    c.style.transition = '';
                }
                if (c.classList.contains('cmt-marker')) {
                    c.style.left = `${col.left - 10}px`;
                    return;
                }
                // (in a narrow pane the open card lies over the page's edge, inside the pane)
                c.style.left = `${narrow ? Math.max(4, Math.min(col.left, host.width - (COLUMN - 24) - 4)) : col.left}px`;
                c.style.width = `${COLUMN - 24}px`;
            });
        }
    }
    // ---------------------------------------------------------------- changes
    change(t, kind) {
        this.file.ed.update(t, kind);
    }
    withComments(t, comments) {
        return { ...t, comments: Object.keys(comments).length ? comments : undefined };
    }
    setThread(id, patch, kind) {
        const f = this.file;
        const c = f?.t.comments?.[id];
        if (!f || !c)
            return;
        const now = patch(c);
        // (nothing changed: no step)
        if (now === c)
            return;
        this.change(this.withComments(f.t, { ...f.t.comments, [id]: now }), kind);
    }
    actions(id) {
        const note = (text, runs) => withNoteRuns({ author: reviewAuthor() || 'Author', date: revisionDate(), text }, text, runs);
        return {
            edit: (text, reply, runs) => {
                this.editing = null;
                // (built again even when nothing changed: an edit left as it was, or Escaped, leaves its box in the card)
                this.built = null;
                this.setThread(id, (c) => {
                    if (reply === undefined)
                        return withNoteRuns(c, text, runs);
                    const was = c.replies?.[reply];
                    const now = was && withNoteRuns(was, text, runs);
                    if (!was || now === was)
                        return c;
                    const replies = [...(c.replies ?? [])];
                    replies[reply] = now;
                    return { ...c, replies };
                }, 'Edit Comment');
                this.update();
                this.h.focus();
            },
            reply: async (text, runs) => {
                const f = this.file;
                if (!reviewAuthor() && !(await this.h.askName()))
                    return;
                // (another document shown while the name was asked for: the reply is not put on its comment)
                if (this.file !== f)
                    return;
                this.setThread(id, (c) => ({ ...c, replies: [...(c.replies ?? []), note(text, runs)] }), 'Reply to Comment');
                this.active = id;
                this.update();
            },
            removeReply: (i) => this.setThread(id, (c) => ({ ...c, replies: (c.replies ?? []).filter((_, k) => k !== i) }), 'Delete Reply'),
            resolve: (done) => this.setThread(id, (c) => ({ ...c, done: done || undefined }), done ? 'Resolve Comment' : 'Reopen Comment'),
            remove: () => this.remove(id),
            focus: () => this.goTo(id),
            // a new comment left empty goes as if never made (one step with its making, for Undo)
            cancelNew: () => { this.editing = null; this.remove(id, null); this.h.focus(); },
        };
    }
    /** Review > New Comment: on the selection, or on the word at the caret. */
    async add() {
        const f = this.file;
        if (!f)
            return;
        if (!reviewAuthor() && !(await this.h.askName()))
            return;
        // (another document shown while the name was asked for: the comment is not put into this one's text there)
        if (this.file !== f)
            return;
        const ed = f.ed;
        const span = commentSpan(plainText(ed.t.runs), ed.start, ed.end);
        if (!span) {
            this.h.flash('Select some text first: a comment attaches to the selected text.');
            return;
        }
        const id = nextCommentId(f.t.comments);
        const c = { author: reviewAuthor() || 'Author', date: revisionDate(), text: '' };
        const t = this.withComments({ ...f.t, runs: markComment(f.t.runs, span[0], span[1], id) }, { ...f.t.comments, [id]: c });
        this.shown = true;
        this.active = id;
        this.editing = id;
        this.change(t, 'New Comment');
        this.update();
    }
    /** Delete a comment (the one looked at, when none is named). `kind` null joins the last Undo step. */
    remove(id = this.active, kind = 'Delete Comment') {
        const f = this.file;
        if (!f || id === null || !f.t.comments?.[id]) {
            if (id === null)
                this.h.flash('Click in commented text, or on a comment card, first.');
            return;
        }
        const { [id]: _, ...rest } = f.t.comments;
        if (this.active === id)
            this.active = null;
        this.change(this.withComments({ ...f.t, runs: unmarkComment(f.t.runs, id) }, rest), kind);
        this.update();
    }
    /** Delete every comment in the document. */
    removeAll() {
        const f = this.file;
        if (!f || !f.t.comments) {
            this.h.flash('There are no comments.');
            return;
        }
        let runs = f.t.runs;
        for (const id of Object.keys(f.t.comments))
            runs = unmarkComment(runs, Number(id));
        this.active = null;
        this.change({ ...f.t, runs, comments: undefined }, 'Delete All Comments');
        this.update();
    }
    /** Mark the comment looked at as resolved (or open again). */
    toggleResolved() {
        const id = this.active;
        const c = id !== null ? this.file?.t.comments?.[id] : undefined;
        if (id === null || !c) {
            this.h.flash('Click in commented text, or on a comment card, first.');
            return;
        }
        this.setThread(id, (x) => ({ ...x, done: !x.done || undefined }), c.done ? 'Reopen Comment' : 'Resolve Comment');
        this.update();
    }
    /** Select a comment's words and look at it. */
    goTo(id) {
        const f = this.file;
        const p = this.placed().find((x) => x.id === id);
        if (!f || !p)
            return;
        f.endBox();
        this.active = id;
        f.ed.select(p.start, p.end);
        const r = this.view.rangeRects(p.start, p.end)[0];
        if (r)
            this.view.reveal(r, 80);
        this.update();
    }
    /** The next comment after the caret (or the one before it). */
    step(forward) {
        const f = this.file;
        const list = this.placed();
        if (!f || !list.length) {
            this.h.flash('There are no comments.');
            return;
        }
        const at = f.ed.start;
        const cur = this.active !== null ? list.findIndex((p) => p.id === this.active) : -1;
        let next;
        if (cur >= 0)
            next = list[(cur + (forward ? 1 : list.length - 1)) % list.length];
        else
            next = forward ? list.find((p) => p.start > at) ?? list[0] : [...list].reverse().find((p) => p.start < at) ?? list[list.length - 1];
        this.goTo(next.id);
        this.h.focus();
    }
    /** Review > Show Comments. */
    toggleShown() {
        this.shown = !this.shown;
        this.update();
        this.view.redraw();
    }
}
