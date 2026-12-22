// The Find and Replace box of Document mode (Ctrl+F, Ctrl+H): it floats over the top right of
// the pages, lights up every place the words are found, steps through them, and replaces one or
// all of them, optionally changing how they look (make every CH2Cl2 a formula, every "in vacuo"
// italic). Every replacement is one step to undo.
import { OBJECT_CHAR } from '../document/document';
import { trackFormattingIn, trackingFormatting } from '../document/revisions';
import * as rt from '../richtext';
import { findIn, findToReplace, lookPatch, replaceRanges, trackedReplaceRanges } from '../document/find';
import { fieldKeepsUndo, historyKeys, isTypingField, settleField } from '../editor/field-keys';
import { addInfo } from './info-tip';
const LOOKS = [
    { key: 'formula', label: 'CH₂', title: 'Chemical formula: numbers as subscripts, charges as superscripts (CH₂Cl₂)' },
    { key: 'bold', label: '<b>B</b>', title: 'Bold' },
    { key: 'italic', label: '<i>I</i>', title: 'Italic' },
    { key: 'underline', label: '<u>U</u>', title: 'Underline' },
    { key: 'sub', label: 'x₂', title: 'Subscript' },
    { key: 'sup', label: 'x²', title: 'Superscript' },
    { key: 'plain', label: 'Plain', title: 'Remove bold, italic, underline, subscript, superscript and formula first' },
];
/** These each set where characters sit, so choosing one turns the others off. */
const POSITION = ['formula', 'sub', 'sup'];
export class DocFind {
    host;
    el;
    /** The places found, in order. */
    hits = [];
    look = {};
    /** Where the caret was when the box opened: typing finds the first place from there. */
    origin = 0;
    findBox;
    withBox;
    countEl;
    replaceEl;
    toggleEl;
    /** Finding only: no Replace row, and Ctrl+H does nothing. */
    findOnly;
    /** Replacing done by the host (SI mode's Live Preview writes the fields the words come from): no look buttons. */
    replacer;
    /** The host's text shown is its stored text again (false: it said why not). */
    ready;
    /** Something was replaced since the box opened: Undo puts it back from here too. */
    replaced = false;
    /** A replacement was made: what the boxes hold was used, so Undo is the text's until something is typed in them. */
    didReplace() {
        this.replaced = true;
        settleField(this.findBox);
        settleField(this.withBox);
    }
    /** A host Replace is under way: another waits for it, never acting on text it has changed. */
    busy = false;
    constructor(parent, host, opts = {}) {
        this.host = host;
        this.findOnly = !!opts.findOnly;
        this.replacer = opts.replace ?? null;
        this.ready = opts.ready ?? (async () => true);
        const el = document.createElement('div');
        el.className = 'doc-find';
        el.setAttribute('role', 'search');
        el.hidden = true;
        el.innerHTML = `
      <div class="df-row">
        <button type="button" class="df-toggle" data-act="toggle" title="Show or hide Replace (Ctrl+H)" aria-expanded="false">›</button>
        <input type="search" class="df-find" placeholder="Find" aria-label="Find in the document" spellcheck="false" />
        <span class="df-count muted" aria-live="polite"></span>
        <button type="button" data-act="prev" title="The one before (Shift+Enter)">↑</button>
        <button type="button" data-act="next" title="The next one (Enter)">↓</button>
        <button type="button" data-act="close" title="Close (Esc)">×</button>
      </div>
      <div class="df-row df-opts">
        <label class="check small"><input type="checkbox" class="df-case" /> Match case</label>
        <label class="check small"><input type="checkbox" class="df-word" /> Whole words</label>
      </div>
      <div class="df-replace" hidden>
        <div class="df-row">
          <input type="text" class="df-with" placeholder="Replace with" aria-label="Replace with" spellcheck="false" />
          <button type="button" data-act="one" title="Replace this one and go to the next (Enter in this box)">Replace</button>
          <button type="button" data-act="all" title="Replace every one (one step to undo)">Replace All</button>
        </div>
        <div class="df-row df-look" role="group" aria-label="Replacement formatting">
          <span class="muted">Make it</span>
          ${LOOKS.map((l) => `<button type="button" data-look="${l.key}" aria-pressed="false" title="${l.title}">${l.label}</button>`).join('')}
        </div>
      </div>`;
        parent.append(el);
        this.el = el;
        this.findBox = el.querySelector('.df-find');
        this.withBox = el.querySelector('.df-with');
        this.countEl = el.querySelector('.df-count');
        this.replaceEl = el.querySelector('.df-replace');
        this.toggleEl = el.querySelector('.df-toggle');
        if (this.findOnly) {
            this.toggleEl.remove();
            this.replaceEl.remove();
        }
        if (this.replacer)
            el.querySelector('.df-look')?.remove();
        else
            addInfo(el.querySelector('.df-look > span'), 'Leave “Replace with” empty to change only the formatting of matched text.');
        this.findBox.addEventListener('input', () => { this.refresh(); this.go(0); });
        for (const c of el.querySelectorAll('input[type=checkbox]'))
            c.addEventListener('change', () => { this.refresh(); this.go(0); });
        el.addEventListener('keydown', (e) => this.key(e));
        el.addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b)
                return;
            const look = b.dataset.look;
            if (look) {
                this.toggleLook(look);
                this.withBox.focus();
                return;
            }
            switch (b.dataset.act) {
                case 'toggle':
                    this.showReplace(this.replaceEl.hidden);
                    break;
                case 'prev':
                    this.go(-1);
                    break;
                case 'next':
                    this.go(1);
                    break;
                case 'close':
                    this.close();
                    break;
                case 'one':
                    this.replaceOne();
                    break;
                case 'all':
                    this.replaceAll();
                    break;
            }
        });
    }
    get open() {
        return !this.el.hidden;
    }
    /** Ctrl+F (find) or Ctrl+H (find and replace). Short selected text becomes what is looked for. */
    show(replace) {
        const f = this.host.file();
        if (!f)
            return;
        const ed = f.ed;
        const sel = ed.text.slice(ed.start, ed.end);
        if (sel && sel.length <= 80 && !sel.includes('\n') && !sel.includes(OBJECT_CHAR))
            this.findBox.value = sel;
        this.origin = ed.start;
        if (this.el.hidden)
            this.replaced = false;
        this.el.hidden = false;
        if (replace)
            this.showReplace(true);
        this.refresh();
        this.findBox.focus();
        this.findBox.select();
    }
    /** Hide the box (and put the keyboard back in the document, unless another tab is coming). */
    close(focus = true) {
        if (this.el.hidden)
            return;
        this.el.hidden = true;
        this.hits = [];
        this.host.redraw();
        if (focus)
            this.host.focus();
    }
    showReplace(on) {
        if (this.findOnly)
            return;
        this.replaceEl.hidden = !on;
        this.toggleEl.setAttribute('aria-expanded', String(on));
        this.toggleEl.textContent = on ? '⌄' : '›';
        if (on && this.open)
            this.withBox.focus();
    }
    options() {
        return {
            matchCase: this.el.querySelector('.df-case').checked,
            wholeWord: this.el.querySelector('.df-word').checked,
        };
    }
    /** Look again (the words or the text changed). */
    refresh() {
        const f = this.host.file();
        this.hits = f && this.open ? findIn(f.t.runs, f.ed.text, this.findBox.value, this.options(), f.ed.isAnchor) : [];
        this.showCount();
        this.host.redraw();
    }
    /** The found place that is selected now, if any. */
    current() {
        const ed = this.host.file()?.ed;
        return ed ? this.hits.findIndex(([a, b]) => a === ed.start && b === ed.end) : -1;
    }
    showCount() {
        if (!this.findBox.value) {
            this.countEl.textContent = '';
            return;
        }
        const n = this.hits.length, i = this.current();
        this.countEl.textContent = !n ? 'Not found' : i >= 0 ? `${i + 1} of ${n}` : `${n} found`;
    }
    /** Select the next (1) or previous (-1) place, or (0) the first from where the box opened. */
    go(dir) {
        const ed = this.host.file()?.ed;
        const h = this.hits, n = h.length;
        if (!ed || !n) {
            this.showCount();
            return;
        }
        const cur = this.current();
        let i;
        if (dir === 0)
            i = cur >= 0 ? cur : Math.max(0, h.findIndex(([a]) => a >= this.origin));
        else if (cur >= 0)
            i = (cur + dir + n) % n;
        else if (dir > 0)
            i = Math.max(0, h.findIndex(([a]) => a >= ed.end));
        else {
            const j = h.map(([, b]) => b <= ed.start).lastIndexOf(true);
            i = j >= 0 ? j : n - 1;
        }
        ed.select(h[i][0], h[i][1]);
        this.showCount();
        this.host.found?.();
    }
    toggleLook(key) {
        const on = !this.look[key];
        this.look = { ...this.look, [key]: on || undefined };
        if (on && POSITION.includes(key))
            for (const k of POSITION)
                if (k !== key)
                    delete this.look[k];
        for (const b of this.el.querySelectorAll('[data-look]'))
            b.setAttribute('aria-pressed', String(!!this.look[b.dataset.look]));
    }
    /** A change of look only (no replacement text), marked as a formatting change when changes are tracked and so are formatting changes (as formatting by hand is). */
    formatTracked(before, after, hits, keep) {
        const who = keep && trackingFormatting() ? this.host.file()?.ed.track?.() : null;
        return who ? trackFormattingIn(before, after, hits, who) : after;
    }
    /** Replace the selected place, then go to the next. */
    replaceOne() {
        if (this.findOnly)
            return;
        const f = this.host.file();
        if (!f)
            return;
        if (this.replacer) {
            void this.hostReplace(false);
            return;
        }
        const i = this.current();
        if (i < 0) {
            this.go(1);
            return;
        }
        const [a, b] = this.hits[i];
        const with_ = this.withBox.value;
        const keep = !with_ && lookPatch(this.look) !== null;
        const who = keep ? null : f.ed.track?.();
        let after;
        if (who) {
            // tracked: the old words stay, struck through, with the new ones after them
            const got = trackedReplaceRanges(f.t, [[a, b]], with_, this.look, f.ed.defaults, who, f.ed.isAnchor);
            after = got.caret;
            f.ed.update(got.t, 'Replace', after, after);
        }
        else {
            const runs = this.formatTracked(f.t.runs, replaceRanges(f.t.runs, [[a, b]], with_, this.look, f.ed.defaults, f.ed.isAnchor), [[a, b]], keep);
            after = keep ? b : a + with_.length;
            f.ed.update({ ...f.t, runs }, 'Replace', after, after);
        }
        this.didReplace();
        // the text changed, so the places were found again; go to the next one from here
        this.refresh();
        const h = this.hits;
        if (!h.length)
            return;
        const j = Math.max(0, h.findIndex(([x]) => x >= after));
        f.ed.select(h[j][0], h[j][1]);
        this.showCount();
    }
    /**
     * Replace done by the host, which writes where the words come from: the text is looked at again
     * once it shows what is stored (before and after), and one Replace at a time.
     */
    async hostReplace(all) {
        if (this.busy || !this.replacer)
            return;
        this.busy = true;
        try {
            if (!(await this.ready()))
                return;
            this.refresh();
            const f = this.host.file();
            if (!f || !this.hits.length) {
                this.host.flash('Nothing to replace: no matches found.');
                return;
            }
            const with_ = this.withBox.value;
            if (all) {
                const { hits, left } = this.toReplace(f.t.runs, f.ed.text, f.ed.isAnchor);
                if (!hits.length) {
                    this.host.flash(`Nothing replaced. ${left}`, 6000);
                    return;
                }
                const n = await this.replacer(hits, with_, left);
                if (n)
                    this.didReplace();
                await this.ready();
                this.refresh();
                // (the host says so itself, with this, when it left any of these)
                if (left && n === hits.length)
                    this.host.flash(`Replaced ${n === 1 ? 'one match' : `${n} matches`}. ${left}`, 6000);
                return;
            }
            const i = this.current();
            if (i < 0) {
                this.go(1);
                return;
            }
            const [a, b] = this.hits[i];
            const n = await this.replacer([[a, b]], with_);
            if (n)
                this.didReplace();
            await this.ready();
            this.refresh();
            // the next place from after this one (the text before it is as it was)
            const from = n ? a + with_.length : b;
            const h = this.hits, g = this.host.file()?.ed;
            if (!h.length || !g)
                return;
            const j = h.findIndex(([x]) => x >= from);
            const k = j >= 0 ? j : 0;
            g.select(h[k][0], h[k][1]);
            this.showCount();
            this.host.found?.();
        }
        finally {
            this.busy = false;
        }
    }
    /** What Replace All changes, and what to say of the matches it leaves (Replace still changes those, one at a time). */
    toReplace(runs, text, skip) {
        const hits = findToReplace(runs, text, this.findBox.value, this.options(), skip);
        // (left: those found that nothing replaced overlaps; both lists are in text order)
        let k = 0;
        const n = this.hits.filter(([a, b]) => { while (k < hits.length && hits[k][1] <= a)
            k++; return !(k < hits.length && hits[k][0] < b); }).length;
        return { hits, left: !n ? '' : `${n === 1 ? 'One match with a raised or lowered letter was' : `${n} matches with raised or lowered letters were`} left as ${n === 1 ? 'it is' : 'they are'}: use Replace to change ${n === 1 ? 'it' : 'them one at a time'}.` };
    }
    replaceAll() {
        if (this.findOnly)
            return;
        const f = this.host.file();
        if (!f || !this.hits.length) {
            this.host.flash('Nothing to replace: no matches found.');
            return;
        }
        const with_ = this.withBox.value;
        if (this.replacer) {
            void this.hostReplace(true);
            return;
        }
        const { hits, left } = this.toReplace(f.t.runs, f.ed.text, f.ed.isAnchor), n = hits.length;
        if (!n) {
            this.host.flash(`Nothing replaced. ${left}`, 6000);
            return;
        }
        const keep = !with_ && lookPatch(this.look) !== null;
        const who = keep ? null : f.ed.track?.();
        const next = who ? trackedReplaceRanges(f.t, hits, with_, this.look, f.ed.defaults, who, f.ed.isAnchor).t : { ...f.t, runs: this.formatTracked(f.t.runs, replaceRanges(f.t.runs, hits, with_, this.look, f.ed.defaults, f.ed.isAnchor), hits, keep) };
        const at = Math.min(f.ed.start, rt.plainText(next.runs).length);
        f.ed.update(next, 'Replace All', at, at);
        this.didReplace();
        this.refresh();
        const what = n === 1 ? 'one match' : `${n} matches`, them = n === 1 ? 'it' : 'them';
        const said = `${keep ? 'Changed the style of' : with_ ? 'Replaced' : 'Deleted'} ${what}. Ctrl+Z restores ${them}.`;
        if (left)
            this.host.flash(`${said} ${left}`, 8000);
        else
            this.host.flash(said);
    }
    key(e) {
        const ctrl = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        // the document's own keys don't act while typing here; Undo and Redo do after a Replace, until something else is typed in the box (main.ts runs them)
        const history = this.replaced ? historyKeys.of(e) : null;
        if (history && !(isTypingField(e.target) && fieldKeepsUndo(e.target, history === 'redo')))
            return;
        e.stopPropagation();
        if (e.key === 'Escape') {
            e.preventDefault();
            this.close();
            return;
        }
        if (ctrl && k === 'f') {
            e.preventDefault();
            this.findBox.focus();
            this.findBox.select();
            return;
        }
        if (ctrl && k === 'h') {
            e.preventDefault();
            this.showReplace(true);
            return;
        }
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox')
            return;
        e.preventDefault();
        if (e.target === this.withBox && !this.findOnly) {
            if (ctrl)
                this.replaceAll();
            else
                this.replaceOne();
        }
        else
            this.go(e.shiftKey ? -1 : 1);
    }
}
