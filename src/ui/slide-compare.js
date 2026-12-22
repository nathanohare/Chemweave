// Review > Compare for slides: a box beside the deck listing each difference from the other
// version (slides inserted, deleted or changed there), with the two versions side by side in
// small pictures. Accept takes the other version's slide into this deck (one undo step each);
// Reject leaves this deck as it is. Accept All and Reject All do the rest; End Review closes it.
import { FloatBox } from './float-box';
import { paintSlide } from '../deck/slide-view';
import { onImageReady } from '../render/images';
import { compareDecks, matchSlides, stable } from '../deck/compare';
import { isFileVersion } from '../deck/other-version';
import { isBuiltinLayout, layoutDef } from '../deck/deck';
/** A deck's slides as compared. */
export function viewsOf(d) {
    // (a layout of the deck's own by what it is, not its id: each deck numbers its own u1, u2…, and
    // Accept brings another version's u1 in under a new id when this deck's u1 is another layout)
    // (built once a layout, not once a slide: a layout can hold large pictures)
    const keys = new Map();
    const layout = (id) => {
        if (isBuiltinLayout(id))
            return id;
        let key = keys.get(id);
        if (key === undefined)
            keys.set(id, (key = `own:${stable({ ...layoutDef(d.master, id), id: '' })}`));
        return key;
    };
    // (a reference by what it is, not by the id each deck gives it: the same paper cited in both versions is no change;
    // a References slide set to list them all shows the deck's whole list, which Accept brings over with it)
    const refOf = (id) => { const r = d.references.find((x) => x.id === id); if (!r)
        return id; const { id: _id, ...rest } = r; return rest; };
    return d.slides.map((s, i) => ({ layout: layout(s.layout), contents: d.docOf(i).contents(), notes: s.notes, show: { transition: s.transition, anims: s.anims, hidden: s.hidden, background: s.background, hideGraphics: s.hideGraphics, hf: s.hf }, extra: { comments: s.comments, refs: (s.refList?.which === 'all' ? d.references.map((r) => r.id) : s.refs)?.map(refOf), refLook: s.refLook, refList: s.refList, canvas: s.canvas, notesLook: s.notesLook, ownItems: s.ownItems } }));
}
const W = 132;
export class SlideComparePane {
    host;
    box;
    summary;
    list;
    mine = null;
    theirs = null;
    items = [];
    /** This deck's slides as they were when the review began (to find where an inserted slide goes once slides around it have gone). */
    original = [];
    /** Slides put in by Accept in place of others (old → new). */
    replaced = new Map();
    /** The other version's slides matched with this deck's (as they were when the comparison began): where links to them go. */
    pairs = new Map();
    constructor(host) {
        this.host = host;
        // pinned, it stands down the right side of the window, as PowerPoint's Revisions pane
        this.box = new FloatBox('Compare', () => this.box.dock(!this.box.docked));
        this.box.el.classList.add('sc-pane');
        this.summary = document.createElement('p');
        this.summary.className = 'sc-summary';
        this.summary.setAttribute('role', 'status');
        const bar = document.createElement('div');
        bar.className = 'sc-bar';
        const btn = (label, title, run) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.addEventListener('click', run);
            return b;
        };
        bar.append(btn('Accept All', 'Take every remaining change from the other version', () => this.all(true)), btn('Reject All', 'Keep this presentation as is for every remaining change', () => this.all(false)), btn('End Review', 'Close the comparison (unaccepted changes are not applied)', () => this.close()));
        this.list = document.createElement('div');
        this.list.className = 'sc-list';
        this.box.body.append(this.summary, bar, this.list);
        // closed with its × or Esc as well as End Review: the other version is let go and nothing is watched (F833)
        this.box.onClose = () => this.release();
    }
    get open() {
        return this.box.open;
    }
    close() {
        this.box.close();
        this.release();
    }
    /** Let go of both decks, the pictures and the image watcher. */
    release() {
        this.mine = this.theirs = null;
        this.items = [];
        this.thumbs = [];
        this.queue = [];
        this.rows.clear();
        this.original = [];
        this.replaced.clear();
        this.pairs.clear();
        this.seen = '';
        this.unwatch?.();
        this.unwatch = null;
        if (this.frame) {
            cancelAnimationFrame(this.frame);
            this.frame = 0;
        }
        clearTimeout(this.repaintTimer);
        this.list.replaceChildren();
    }
    unwatch = null;
    thumbs = [];
    /** Pictures waiting to be drawn, a few to a frame, so a long list doesn't hold the window up (F184). */
    queue = [];
    frame = 0;
    repaintTimer = 0;
    /** Each change's row as last made, and what it showed, to keep it when nothing about it changed. */
    rows = new Map();
    seen = '';
    /**
     * The deck changed (an edit, Undo or Redo): a change accepted and then undone is open again,
     * and one redone accepted again.
     */
    deckChanged(d) {
        if (!this.open || d !== this.mine)
            return;
        const key = `${d.slides.map((s) => s.id).join(',')}|${this.items.map((it) => this.stateOf(it)).join('')}`;
        if (key !== this.seen)
            this.render();
        // a slide of this deck edited while the pane is open: its picture is drawn again (F184)
        const stale = this.thumbs.filter((t) => {
            const k = t.slide ? d.slides.indexOf(t.slide) : -1;
            return k >= 0 && t.d === d && d.docOf(k).version !== t.v;
        });
        if (stale.length)
            this.enqueue(stale);
    }
    /** Where a change stands now: an accepted one whose slide Undo took back (or put back) is open again. */
    stateOf(it) {
        if (it.state !== 'accepted' || !it.made || !this.mine)
            return it.state;
        const there = this.mine.slides.includes(it.made);
        return (it.change.kind === 'deleted' ? !there : there) ? 'accepted' : 'open';
    }
    /** Compare `mine` (the deck showing) with `theirs` (another version, named `name`) and list the changes. */
    start(mine, theirs, name, near) {
        this.mine = mine;
        this.theirs = theirs;
        this.original = mine.slides.slice();
        this.replaced.clear();
        this.rows.clear();
        const changes = compareDecks(viewsOf(mine), viewsOf(theirs));
        this.pairs = new Map(matchSlides(viewsOf(mine), viewsOf(theirs)).pairs.map(([i, j]) => [theirs.slides[j], mine.slides[i]]));
        this.items = changes.map((c) => ({
            change: c,
            state: 'open',
            slide: c.kind === 'inserted' ? (mine.slides[c.after] ?? null) : mine.slides[c.mine],
        }));
        this.box.title = `Compare with ${name}`;
        // pictures still loading draw grey at first: the thumbnails again once they are in
        this.unwatch?.();
        this.unwatch = onImageReady(() => {
            if (!this.open)
                return;
            // pictures load one after another: one repaint when they have stopped coming (F834)
            clearTimeout(this.repaintTimer);
            this.repaintTimer = window.setTimeout(() => { if (this.open)
                this.enqueue(this.thumbs); }, 150);
        });
        this.render();
        this.box.show(near);
        return changes.length;
    }
    /** Where a slide of the original deck is now (following slides put in its place, unless Undo took them back), or -1. */
    where(s) {
        let at = s;
        let found = this.mine.slides.indexOf(at);
        for (let n = 0; this.replaced.has(at) && n < 1000; n++) {
            at = this.replaced.get(at);
            const k = this.mine.slides.indexOf(at);
            if (k >= 0)
                found = k;
        }
        return found;
    }
    /**
     * The place an inserted slide goes in after: the slide put in before it at the same place when
     * it was (the other version's order is kept, whichever is accepted first), else its slide, or
     * the nearest earlier one still in the deck.
     */
    after(it) {
        const theirs = (x) => (x.change.kind === 'inserted' ? x.change.theirs : -1);
        let before;
        for (const o of this.items) {
            if (o === it || o.change.kind !== 'inserted' || o.slide !== it.slide || !o.made || this.stateOf(o) !== 'accepted')
                continue;
            if (theirs(o) < theirs(it) && (!before || theirs(o) > theirs(before)))
                before = o;
        }
        if (before) {
            const k = this.mine.slides.indexOf(before.made);
            if (k >= 0)
                return k;
        }
        const anchor = it.slide;
        if (!anchor)
            return -1;
        for (let o = this.original.indexOf(anchor); o >= 0; o--) {
            const k = this.where(this.original[o]);
            if (k >= 0)
                return k;
        }
        return -1;
    }
    ready() {
        if (!this.mine || this.host.deck() !== this.mine) {
            this.host.flash('Switch back to the presentation being compared to accept changes.');
            return false;
        }
        return true;
    }
    /** Accept one change; false when it could not be made. `ids`: numbers set aside for the other version's slides going in with it (Accept All). */
    accept(it, ids) {
        const mine = this.mine, theirs = this.theirs;
        const c = it.change;
        // (a version read from a file numbers its slides by their places there: a link to one of its slides goes to
        // the slide here matched with it, where that is now. Another open version numbers them as this deck does,
        // so its links already name the right slides here and stay as they are)
        const file = isFileVersion(theirs);
        const links = new Map();
        if (file) {
            for (const [t, m] of this.pairs) {
                const k = this.where(m);
                if (k >= 0)
                    links.set(t.id, mine.slides[k].id);
            }
            // (and to a slide of theirs put in here by an earlier Accept, the slide it became, while it is still here)
            for (const o of this.items) {
                if (o.change.kind !== 'inserted' || !o.made || this.stateOf(o) !== 'accepted' || !mine.slides.includes(o.made))
                    continue;
                const t = theirs.slides[o.change.theirs];
                if (t)
                    links.set(t.id, o.made.id);
            }
        }
        const from = (k) => ({ ...theirs.copySlides([k]), version: true, ...(ids?.size ? { ids } : {}), ...(file ? { links, theirs: theirs.slides.map((x) => x.id) } : {}) });
        if (c.kind === 'inserted') {
            const after = this.after(it);
            mine.pasteSlides(from(c.theirs), false, after);
            it.made = mine.slides[after + 1];
        }
        else if (c.kind === 'deleted') {
            const i = this.where(it.slide);
            if (i < 0)
                return false;
            const gone = mine.slides[i];
            if (!mine.remove([i])) {
                this.host.flash("The presentation's last slide can't be deleted.");
                return false;
            }
            it.made = gone;
        }
        else {
            const i = this.where(it.slide);
            if (i < 0)
                return false;
            const old = mine.slides[i];
            if (!mine.replaceSlide(i, from(c.theirs)))
                return false;
            it.made = mine.slides[i];
            this.replaced.set(old, it.made);
        }
        it.state = 'accepted';
        return true;
    }
    decide(it, yes) {
        if (this.stateOf(it) !== 'open')
            return;
        if (yes) {
            if (!this.ready() || !this.accept(it))
                return;
            this.host.changed();
        }
        else
            it.state = 'rejected';
        this.render();
    }
    all(yes) {
        if (yes && !this.ready())
            return;
        let n = 0;
        // (the slides going in, each given its number here first: a link from one to another is kept, whichever goes in first)
        const coming = yes ? this.items.filter((it) => this.stateOf(it) === 'open' && it.change.kind === 'inserted').map((it) => this.theirs.slides[it.change.theirs]?.id).filter((x) => x !== undefined) : [];
        const fresh = coming.length ? this.mine.reserveSlideIds(coming.length) : [];
        const ids = new Map(coming.map((id, k) => [id, fresh[k]]));
        const each = () => {
            for (const it of this.items) {
                if (this.stateOf(it) !== 'open')
                    continue;
                if (!yes) {
                    it.state = 'rejected';
                    n++;
                }
                else if (this.accept(it, ids))
                    n++;
            }
        };
        // Accept All is one step: one Undo takes every accepted change back (F183)
        if (yes)
            this.mine.group('Accept All Changes', each);
        else
            each();
        if (yes && n)
            this.host.changed();
        this.host.flash(`${yes ? 'Accepted' : 'Rejected'} ${n} change${n === 1 ? '' : 's'}.`);
        this.render();
    }
    /** Go to the slide a change is about (or the one it would go in after). */
    goTo(it) {
        if (!this.mine || this.host.deck() !== this.mine)
            return;
        const c = it.change;
        // a slide to go in at the start has none before it: its place is the first slide (F835)
        if (c.kind === 'inserted') {
            this.mine.go(Math.max(0, this.after(it)));
            return;
        }
        if (!it.slide)
            return;
        const i = this.where(it.slide);
        if (i >= 0)
            this.mine.go(i);
    }
    render() {
        if (this.mine)
            this.seen = `${this.mine.slides.map((s) => s.id).join(',')}|${this.items.map((it) => this.stateOf(it)).join('')}`;
        const left = this.items.filter((i) => this.stateOf(i) === 'open').length;
        this.summary.textContent = !this.items.length
            ? 'The two versions are the same: no changes to review.'
            : left
                ? `${left} of ${this.items.length} change${this.items.length === 1 ? '' : 's'} to review.`
                : `All ${this.items.length} change${this.items.length === 1 ? '' : 's'} reviewed.`;
        // a change that looks as it did keeps its row (and its pictures): only the ones that changed are made again (F184)
        const rows = new Map();
        const fresh = [];
        for (const it of this.items) {
            const how = this.howOf(it);
            let r = this.rows.get(it);
            if (!r || r.how !== how) {
                this.thumbs = [];
                const el = this.row(it);
                r = { how, el, thumbs: this.thumbs };
                fresh.push(...r.thumbs);
            }
            rows.set(it, r);
        }
        this.rows = rows;
        this.thumbs = [...rows.values()].flatMap((r) => r.thumbs);
        this.list.replaceChildren(...[...rows.values()].map((r) => r.el));
        this.enqueue(fresh);
    }
    /** What a change's row shows: its state, and where in this deck its slide is now. */
    howOf(it) {
        const state = this.stateOf(it);
        const at = state === 'open' && it.slide && it.change.kind !== 'inserted' ? this.where(it.slide) : -1;
        return `${state}|${at >= 0 ? this.mine.slides[at].id : -1}`;
    }
    /** Draw these pictures, a few to a frame. */
    enqueue(list) {
        for (const t of list)
            if (!this.queue.includes(t))
                this.queue.push(t);
        if (this.frame || !this.queue.length)
            return;
        this.frame = requestAnimationFrame(() => { this.frame = 0; this.drain(); });
    }
    drain() {
        const t0 = performance.now();
        while (this.queue.length) {
            const t = this.queue.shift();
            const at = t.slide ? t.d.slides.indexOf(t.slide) : t.i;
            this.paint(t.cv, t.d, at);
            if (at >= 0 && at < t.d.slides.length)
                t.v = t.d.docOf(at).version;
            if (performance.now() - t0 > 8)
                break;
        }
        if (this.queue.length)
            this.frame = requestAnimationFrame(() => { this.frame = 0; this.drain(); });
    }
    thumb(d, i, label, follow = false) {
        const fig = document.createElement('figure');
        fig.className = 'sc-thumb';
        const cap = document.createElement('figcaption');
        cap.textContent = label;
        if (i >= 0 && i < d.slides.length) {
            const cv = document.createElement('canvas');
            cv.style.width = `${W}px`;
            cv.style.height = `${Math.round((W * d.size.h) / d.size.w)}px`;
            this.thumbs.push({ cv, d, i, ...(follow ? { slide: d.slides[i] } : {}) });
            fig.append(cv);
        }
        else {
            const none = document.createElement('div');
            none.className = 'sc-none';
            none.textContent = 'No slide';
            fig.append(none);
        }
        fig.append(cap);
        return fig;
    }
    paint(cv, d, i) {
        if (i < 0 || i >= d.slides.length)
            return;
        const h = Math.round((W * d.size.h) / d.size.w);
        cv.style.width = `${W}px`;
        cv.style.height = `${h}px`;
        try {
            paintSlide(cv, W, h, window.devicePixelRatio || 1, d.page(i), d.docOf(i), '#fff');
        }
        catch { /* a slide that can't be drawn (no canvas in tests) still lists */ }
    }
    row(it) {
        const c = it.change;
        const row = document.createElement('div');
        const state = this.stateOf(it);
        row.className = `sc-item sc-${state}`;
        const head = document.createElement('button');
        head.type = 'button';
        head.className = 'sc-head';
        const kind = c.kind === 'inserted' ? 'Inserted slide' : c.kind === 'deleted' ? 'Deleted slide' : 'Changed slide';
        head.textContent = `${kind}${c.title ? `: ${c.title}` : ''}`;
        head.title = 'Go to it';
        head.addEventListener('click', () => this.goTo(it));
        const ul = document.createElement('ul');
        ul.className = 'sc-details';
        for (const d of c.details) {
            const li = document.createElement('li');
            li.textContent = d;
            ul.append(li);
        }
        const thumbs = document.createElement('div');
        thumbs.className = 'sc-thumbs';
        const mineAt = c.kind === 'inserted' ? -1 : state === 'open' && it.slide ? this.where(it.slide) : -1;
        if (state === 'open')
            thumbs.append(this.thumb(this.mine, mineAt, 'This presentation', true));
        thumbs.append(this.thumb(this.theirs, c.kind === 'deleted' ? -1 : c.theirs, 'Other version'));
        row.append(head, ul, thumbs);
        if (state === 'open') {
            const bar = document.createElement('div');
            bar.className = 'sc-act';
            const ok = document.createElement('button');
            ok.type = 'button';
            ok.textContent = 'Accept';
            ok.title = c.kind === 'inserted' ? 'Put this slide in' : c.kind === 'deleted' ? 'Delete this slide' : "Use the other version's slide";
            ok.addEventListener('click', () => this.decide(it, true));
            const no = document.createElement('button');
            no.type = 'button';
            no.textContent = 'Reject';
            no.title = 'Keep this presentation as is';
            no.addEventListener('click', () => this.decide(it, false));
            bar.append(ok, no);
            row.append(bar);
        }
        else {
            const s = document.createElement('p');
            s.className = 'muted small';
            s.textContent = state === 'accepted' ? 'Accepted' : 'Rejected';
            row.append(s);
        }
        return row;
    }
}
