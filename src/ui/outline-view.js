// View > Outline View: in place of the slide pictures beside the slide, every slide's title and
// body text as one outline to type in. Enter in a title goes on to its body; Tab and Shift+Tab
// move a body line in and out a level, and Shift+Tab on a line already all the way out makes it
// the title of a new slide (the lines after it go with it). Ctrl+Enter adds a slide after.
// Click a slide's number to edit that slide. Bold, italic, underline and sub- and superscripts
// show as on the slide, and Ctrl+B, Ctrl+I and Ctrl+U set them, as in PowerPoint's outline.
import { applyOutline, outlineLooks, outlineText, parseOutline, slideOutline } from '../deck/outline';
import { RichInput } from './rich-input';
/** A character's look in the outline's box, and back. */
const boxLook = (l) => ({
    ...(l?.bold ? { bold: true } : {}), ...(l?.italic ? { italic: true } : {}), ...(l?.underline ? { underline: true } : {}),
    ...(l?.strike ? { strike: true } : {}), ...(l?.sub ? { pos: 'sub' } : l?.sup ? { pos: 'sup' } : {}),
});
const lookOf = (l) => ({
    ...(l?.bold ? { bold: true } : {}), ...(l?.italic ? { italic: true } : {}), ...(l?.underline ? { underline: true } : {}),
    ...(l?.strike ? { strike: true } : {}), ...(l?.pos === 'sub' ? { sub: true } : l?.pos === 'sup' ? { sup: true } : {}),
});
/** A box of the outline: a slide's title or its body lines, with each character's look. */
class OutlineBox extends RichInput {
    disabled = false;
    constructor(cls, label, placeholder, off, title) {
        super();
        this.className = cls;
        this.setAttribute('aria-label', label);
        this.el.dataset.placeholder = placeholder;
        this.disabled = off;
        if (off) {
            this.el.contentEditable = 'false';
            this.el.setAttribute('aria-disabled', 'true');
        }
        if (title)
            this.el.setAttribute('aria-multiline', 'false');
        // (Ctrl+Z and Ctrl+Y in the box are the box's own Undo, as every rich text box has)
        this.el.addEventListener('input', () => { this.marks(); this.note(); });
        // (text put in by an input method may only be final once its composition ends)
        this.el.addEventListener('compositionend', () => this.note());
    }
    /** Show text with its looks. */
    show(text, looks) {
        this.setText(text, Array.from({ length: text.length }, (_, i) => boxLook(looks[i])));
        this.marks();
        this.settle();
    }
    /** The text as it was at the last settle(), and how much of its start and end every edit since has left alone. */
    before = '';
    settled = '';
    kept = { head: Infinity, tail: Infinity };
    /** Where the text changed, from the caret after the change: what follows the caret is as it was, so a space typed next to another goes where it was typed. */
    note() {
        const now = this.value, was = this.before;
        const max = Math.min(was.length, now.length);
        const end = this.selectionEnd;
        const after = end >= 0 && end <= now.length ? now.length - end : now.length;
        let tail = 0;
        while (tail < max && tail < after && was[was.length - 1 - tail] === now[now.length - 1 - tail])
            tail++;
        let head = 0;
        while (head < max - tail && was[head] === now[head])
            head++;
        // (an edit undone by hand leaves nothing to tell: edits after it are counted afresh)
        this.kept = now === this.settled ? { head: Infinity, tail: Infinity } : { head: Math.min(this.kept.head, head), tail: Math.min(this.kept.tail, tail) };
        this.before = now;
    }
    /** How much of the text at its start and end the edits since the last settle() left alone. */
    edits() { return { ...this.kept }; }
    /** The text now is the slide's: edits are counted from here. */
    settle() { this.before = this.settled = this.value; this.kept = { head: Infinity, tail: Infinity }; }
    /** Each character's look. */
    lookList() { return this.charLooks.map(lookOf); }
    /** Bold, Italic, Underline from the keys, as one step of the box's Undo. */
    toggleLook(key) { this.toggle(key); this.marks(); }
    marks() { this.el.classList.toggle('empty', !this.value); }
}
export class OutlineView {
    hooks;
    el;
    shown = false;
    typing = 0;
    constructor(parent, hooks) {
        this.hooks = hooks;
        this.el = document.createElement('div');
        this.el.id = 'slide-outline';
        this.el.hidden = true;
        this.el.setAttribute('role', 'region');
        this.el.setAttribute('aria-label', 'Outline');
        parent.append(this.el);
    }
    show(on) {
        if (!on)
            this.flush();
        this.shown = on;
        this.el.hidden = !on;
        if (on)
            this.rebuild();
        else
            this.el.replaceChildren();
    }
    /** Keep what is being typed. */
    flush() {
        const el = document.activeElement;
        if (el instanceof HTMLElement && this.el.contains(el))
            el.dispatchEvent(new Event('change'));
    }
    /** The slides the outline was last built from (to tell a change to one slide from a change to the list). */
    built = [];
    /** The presentation the rows were made from: what is typed in them goes only into it, whichever tab shows by then. */
    builtFrom = null;
    /** Counts the times the rows were all made again. */
    made = 0;
    /** The row typed in and not yet written onto its slide (written after a moment's pause, or when it is left). */
    pending = null;
    /** Are the rows made from these very slides, in this order? */
    current(d) {
        return d.slides.length === this.built.length && d.slides.every((s, k) => s === this.built[k]);
    }
    /**
     * The outline again from the slides. Not while typing in it, unless the slides themselves are
     * not the ones its rows were made from (each row knows its slide by its place in the list, so
     * rows left over from before a slide was added would write into the wrong slides), or `force`.
     */
    rebuild(force = false) {
        const d = this.hooks.deck();
        if (!this.shown || !d)
            return;
        if (!force && this.el.contains(document.activeElement) && this.current(d)) {
            this.mark(d.index);
            return;
        }
        // what was typed a moment ago and not yet written goes onto its slide (found by the slide itself: its place may have changed)
        const was = this.pending;
        this.pending = null;
        clearTimeout(this.typing);
        if (was) {
            const k = this.builtFrom?.slides.indexOf(was.slide) ?? -1;
            if (k >= 0)
                this.commit(k, was.title, was.body);
        }
        this.made++;
        const scroll = this.el.scrollTop;
        this.built = d.slides.slice();
        this.builtFrom = d;
        this.el.replaceChildren(...d.slides.map((_s, i) => this.row(d, i)));
        this.mark(d.index);
        this.el.scrollTop = scroll;
    }
    /**
     * After a change on slide i alone (typing on it, a drag there): only its row is made again, so
     * a long deck's outline is not rebuilt for each change. A change to the slides themselves (one
     * added, deleted or moved) rebuilds it all.
     */
    refresh(i) {
        const d = this.hooks.deck();
        if (!this.shown || !d)
            return;
        if (d.slides.length !== this.built.length || d.slides.some((s, k) => s !== this.built[k])) {
            this.rebuild();
            return;
        }
        if (this.el.contains(document.activeElement)) {
            this.mark(d.index);
            return;
        }
        const old = this.el.children[i];
        if (!old || !d.slides[i]) {
            this.rebuild();
            return;
        }
        old.replaceWith(this.row(d, i));
        this.mark(d.index);
    }
    /** Slide i's row of the outline: its number, title and body text. */
    row(d, i) {
        const s = d.slides[i];
        {
            const o = slideOutline(d.docOf(i));
            const row = document.createElement('div');
            row.className = 'ol-slide';
            row.dataset.i = String(i);
            const num = document.createElement('button');
            num.type = 'button';
            num.className = 'ol-num';
            num.textContent = `${i + 1}`;
            num.title = `Edit slide ${i + 1}${s.hidden ? ' (hidden in the show)' : ''}`;
            num.addEventListener('click', () => this.hooks.go(i));
            const col = document.createElement('div');
            col.className = 'ol-col';
            const looks = outlineLooks(d.docOf(i));
            const title = new OutlineBox('ol-title', `Slide ${i + 1} title`, o.title === null ? '(this layout has no title)' : 'Title', o.title === null, true);
            title.show(o.title ?? '', looks.title ?? []);
            const body = new OutlineBox('ol-body', `Slide ${i + 1} text`, o.body === null ? '(no text placeholder)' : 'Text', o.body === null, false);
            // (each line's tabs, for its level, have no look of their own)
            body.show(outlineText(o.body ?? []), (o.body ?? []).flatMap((l, k) => [...Array(l.level).fill(undefined), ...(looks.body?.[k] ?? []), undefined]));
            body.spellcheck = true;
            const made = this.made;
            const commit = () => {
                // (a row taken away with the caret in it says so as it goes: its words are on their slide already, and its
                // place in the list may be another slide's by now)
                if (made !== this.made)
                    return;
                clearTimeout(this.typing);
                if (this.pending?.title === title)
                    this.pending = null;
                this.commit(this.builtFrom?.slides.indexOf(s) ?? -1, title, body);
            };
            // what is typed goes onto the slide after a moment's pause (and when the box is left)
            const soon = () => { clearTimeout(this.typing); this.pending = { slide: s, title, body }; this.typing = window.setTimeout(commit, 400); };
            for (const el of [title, body]) {
                el.addEventListener('input', soon);
                el.addEventListener('change', commit);
                el.addEventListener('blur', commit);
                // Ctrl+B, Ctrl+I, Ctrl+U on the selected words (or on what is typed next)
                el.addEventListener('keydown', (e) => {
                    const k = e.key.toLowerCase();
                    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^[biu]$/.test(k) || el.disabled)
                        return;
                    e.preventDefault();
                    e.stopPropagation();
                    el.toggleLook({ b: 'bold', i: 'italic', u: 'underline' }[k]);
                    commit();
                });
            }
            title.addEventListener('focus', () => this.hooks.deck()?.index !== i && this.hooks.go(i));
            body.addEventListener('focus', () => this.hooks.deck()?.index !== i && this.hooks.go(i));
            title.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    commit();
                    this.addAfter(i);
                }
                else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                    e.preventDefault();
                    body.focus();
                    body.setSelectionRange(0, 0);
                }
                else if (e.key === 'Escape') {
                    commit();
                    this.hooks.focusSlide();
                }
            });
            body.addEventListener('keydown', (e) => this.bodyKey(e, i, title, body));
            col.append(title.el, body.el);
            row.append(num, col);
            return row;
        }
    }
    /** Show which slide is being edited. */
    mark(i) {
        for (const r of this.el.querySelectorAll('.ol-slide'))
            r.classList.toggle('ol-current', r.dataset.i === String(i));
    }
    commit(i, title, body) {
        const d = this.builtFrom;
        if (!d || !d.slides[i])
            return;
        const o = slideOutline(d.docOf(i));
        // (a title is one line: a line break pasted in is a space)
        const t = o.title === null ? null : title.value.replace(/\n/g, ' ');
        const b = o.body === null ? null : parseOutline(body.value);
        const looks = { title: title.lookList(), body: bodyLooks(body.value, body.lookList()) };
        const now = outlineLooks(d.docOf(i));
        const kept = title.edits();
        title.settle();
        if (t === o.title && outlineText(b ?? []) === outlineText(o.body ?? []) && JSON.stringify(looks.title) === JSON.stringify(now.title ?? []) && JSON.stringify(looks.body) === JSON.stringify(now.body ?? []))
            return;
        d.editSlides('Edit Outline', [i], (doc) => { applyOutline(doc, t, b, looks, kept); });
    }
    addAfter(i) {
        const d = this.hooks.deck();
        if (!d)
            return;
        d.insertSlide(i + 1, 'title-content', () => { }, 'New Slide');
        if (!this.current(d))
            this.rebuild(true);
        this.el.querySelectorAll('.ol-title')[i + 1]?.focus();
    }
    bodyKey(e, i, title, body) {
        if (e.key === 'Escape') {
            body.el.dispatchEvent(new Event('change'));
            this.hooks.focusSlide();
            return;
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            body.el.dispatchEvent(new Event('change'));
            this.addAfter(i);
            return;
        }
        if (e.key !== 'Tab')
            return;
        e.preventDefault();
        const v = body.value;
        const start = v.lastIndexOf('\n', body.selectionStart - 1) + 1;
        const endAt = v.indexOf('\n', body.selectionEnd);
        const end = endAt < 0 ? v.length : endAt;
        const lines = v.slice(start, end).split('\n');
        // a level in is a tab or four spaces, as the outline is read (parseOutline)
        const inBy = (l) => (l.startsWith('\t') ? 1 : l.startsWith('    ') ? 4 : 0);
        if (e.shiftKey && lines.every((l) => !inBy(l)) && lines.length === 1) {
            // all the way out already: this line and those after it become a new slide
            const after = v.slice(end + 1);
            const before = v.slice(0, Math.max(0, start - 1));
            // (the words keep their looks on the new slide)
            const all = body.lookList();
            const moved = { title: all.slice(start, end), body: bodyLooks(after, all.slice(end + 1)) };
            body.value = start > 0 ? before : '';
            const d = this.hooks.deck();
            if (!d)
                return;
            // the lines taken out of this slide and the new slide they make are one step to undo
            const was = d.historyLength;
            this.commit(i, title, body);
            const rest = parseOutline(after);
            d.insertSlide(i + 1, 'title-content', (doc) => { applyOutline(doc, lines[0], rest, moved); }, 'New Slide');
            d.joinSince(was, 'New Slide');
            if (!this.current(d))
                this.rebuild(true);
            this.el.querySelectorAll('.ol-title')[i + 1]?.focus();
            return;
        }
        const caret = body.selectionStart, collapsed = caret === body.selectionEnd;
        const moved = lines.map((l) => (e.shiftKey ? l.slice(inBy(l)) : `\t${l}`)).join('\n');
        // each line keeps its own words' looks (subscripts, bold), its tab added or taken off before them
        const all = body.charLooks;
        const looks = all.slice(0, start);
        let p = start;
        lines.forEach((l, k) => {
            if (k)
                looks.push(all[p++] ?? {});
            const out = e.shiftKey ? inBy(l) : 0;
            p += out;
            if (!e.shiftKey)
                looks.push({});
            const n = l.length - out;
            for (let q = 0; q < n; q++)
                looks.push(all[p + q] ?? {});
            p += n;
        });
        for (let q = end; q < all.length; q++)
            looks.push(all[q]);
        body.setValueLooks(v.slice(0, start) + moved + v.slice(end), looks);
        // the caret moves with its line's text; several lines stay picked
        if (collapsed && lines.length === 1) {
            const p = Math.max(start, caret + moved.length - (end - start));
            body.setSelectionRange(p, p);
        }
        else
            body.setSelectionRange(start, start + moved.length);
        body.el.dispatchEvent(new Event('input'));
        this.commit(i, title, body);
    }
}
/** Each body line's characters' looks, its level's tabs (or four spaces) at its start left out (as parseOutline reads it). */
function bodyLooks(text, looks) {
    if (!text)
        return [];
    let at = 0;
    return text.split('\n').map((line) => {
        const lead = /^((?:\t| {4})*)/.exec(line)[1].length;
        const l = looks.slice(at + lead, at + line.length);
        at += line.length + 1;
        return l;
    });
}
