/**
 * Developer ▸ Style Check: marks on screen the parts of the window that break the UI style guide
 * (docs/ui-style.md) as they are drawn now: text cut off, essential controls squeezed, covered or off
 * the window (S100), British spellings (UI rule 2, S29), commands not in Title Case (S70), and type sizes
 * and corner rounding off the tokens (S44). The text lints check the source; this checks what a
 * person sees, in their own window, at their size, with their files open.
 */
import { BRITISH } from '../../scripts/ui-text-spelling.mjs';
import { ESSENTIAL } from '../../scripts/essentials-check.mjs';
import { ownRoot, toolButton } from './dev-capture';
import { closeTips, describe, keepOnTop, toolInfo } from './ui-inspector';
import { isLaidOut } from './annotate-window';
import { TIP_SHOWING } from './info-tip';
/** The type scale and corner tokens (src/app.css :root). */
const TYPE_SCALE = [11, 12, 13, 15, 18];
const CORNERS = [0, 2, 3, 4];
/** Words Title Case leaves in lower case (Chicago Manual of Style, 17th ed., 8.159). */
const SMALL = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'to', 'up', 'via', 'vs', 'with', 'from', 'into', 'onto', 'over']);
/** The parts of the window that are Chemweave's own (not a drawing, document, sheet or slide). */
const CHROME = 'header, .ribbon, .toolbox, footer, dialog, .menu, [role="menu"], #backstage, #tabs, aside, .anw-bar';
/** Content people make: its words and sizes are theirs. */
const CONTENT = 'canvas, svg, .doc-page, .page, .sheet-grid, .slide, [contenteditable], input, textarea, select, .uii, .info-pop';
/**
 * Words that are not Chemweave's own though they sit in its parts: file names on the document tabs,
 * readouts that say what is there ("No problems", "No structure"), key caps and their labels,
 * template cards, and sample text that shows a format ("abc"). Their spelling and case are not
 * checked; a tab's name is cut off with "…" on purpose.
 */
const NOT_OURS = '#tabs .tab, .tab-name, .cr-box, .cr-warnings, .cr-analysis, .kb-key, .tw-card, .rb-sq, [data-user-text]';
const SPELL = 'UI rule 2 (S29)';
function visible(el) {
    if (el.closest('[hidden], dialog:not([open])'))
        return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')
        return false;
    const r = el.getBoundingClientRect();
    // (1 px or less: text kept for screen readers, clipped out of sight on purpose)
    return r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
}
/** Words in a command's name that should start with a capital: "Insert new slide" → ["new", "slide"]. */
export function notTitleCase(name) {
    const words = name.replace(/[…:()"“”]/g, ' ').split(/\s+/).filter(Boolean);
    const out = [];
    words.forEach((w, i) => {
        // first and last words always take a capital; a word with a digit, a dot or a capital inside
        // (pH, e.g., m/z, 3-D, iPad) is written as it is
        if (!/^[a-z][a-z'-]*$/.test(w))
            return;
        if (i > 0 && i < words.length - 1 && SMALL.has(w))
            return;
        out.push(w);
    });
    return out;
}
/** British spellings in a piece of text, by the UI text lint's own list. */
export function britishIn(text) {
    const out = [];
    // every match, not just the first (the patterns have no g flag: each search starts after the last)
    for (const re of BRITISH) {
        let rest = text;
        for (let m = re.exec(rest); m; m = re.exec(rest)) {
            out.push(m[0]);
            rest = rest.slice(m.index + m[0].length);
        }
    }
    return out;
}
/** A command's name: the words on its button, menu item or tab (not a tooltip sentence). */
function commandName(el) {
    const c = el.cloneNode(true);
    for (const k of Array.from(c.querySelectorAll('kbd, svg, .shortcut, [aria-hidden="true"]')))
        k.remove();
    return (c.textContent ?? '').replace(/[▾▸›✓•]/g, '').replace(/\s+/g, ' ').trim();
}
/** Every problem in the window as it is drawn now. */
export function findProblems(doc = document) {
    const out = [];
    // one mark per element and rule
    const add = (el, rule, text) => {
        if (!out.some((p) => p.el === el && p.rule === rule))
            out.push({ el, rule, text });
    };
    const all = Array.from(doc.querySelectorAll('body *')).filter((el) => !el.closest(CONTENT));
    for (const el of all) {
        if (!visible(el))
            continue;
        const cs = getComputedStyle(el);
        const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
        const theirs = !!el.closest(NOT_OURS);
        // text cut off: wider than its box where the box hides the rest, or ending in "…" made by CSS
        if (own && !theirs && (cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) {
            add(el, 'S100', `Text cut off: “${(el.textContent ?? '').trim().slice(0, 40)}”`);
        }
        if (!el.closest(CHROME))
            continue;
        // the five-step type scale (S44), for words in Chemweave's own parts
        if (own) {
            const fs = Math.round(parseFloat(cs.fontSize) * 10) / 10;
            // (size 0 hides a button's text behind its picture on purpose)
            // (an "i" is an icon drawn with a letter, not words)
            if (fs > 0 && !TYPE_SCALE.includes(fs) && !/^[^A-Za-z]*$/.test(el.textContent ?? '') && !el.classList.contains('info-icon'))
                add(el, 'S44', `Type size ${fs} px is not on the scale (11, 12, 13, 15, 18 px)`);
            if (!theirs)
                for (const w of britishIn(Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')))
                    add(el, SPELL, `British spelling “${w}”`);
        }
        if (!theirs)
            spellAttrs(el, add);
        // corner rounding from the tokens (S44); round things stay round
        const rad = parseFloat(cs.borderTopLeftRadius);
        if (rad && !CORNERS.includes(Math.round(rad)) && rad * 2 < Math.min(el.offsetWidth, el.offsetHeight) - 1 && !cs.borderTopLeftRadius.includes('%')) {
            add(el, 'S44', `Corner rounding ${Math.round(rad)} px is not a token (2, 3 or 4 px)`);
        }
        // commands in Title Case (S70)
        const role = el.getAttribute('role') ?? '';
        if (!theirs && (el.tagName === 'BUTTON' || /^menuitem|^tab$/.test(role))) {
            const name = commandName(el);
            if (name && name.length <= 40 && /[A-Za-z]{3}/.test(name)) {
                const low = notTitleCase(name);
                if (low.length)
                    add(el, 'S70', `Not in Title Case: “${name}” (${low.join(', ')})`);
            }
        }
    }
    // the words Chemweave puts on its own fields (placeholders, tooltips, a drop-down's choices),
    // which the loop above leaves out with the field's contents
    for (const el of Array.from(doc.querySelectorAll('input, textarea, select'))) {
        if (!el.closest(CHROME) || el.closest('.uii, [contenteditable]') || !visible(el))
            continue;
        spellAttrs(el, add);
        if (el instanceof HTMLSelectElement)
            for (const o of Array.from(el.options))
                for (const w of britishIn(o.text))
                    add(el, SPELL, `British spelling “${w}” in its choice “${o.text}”`);
    }
    // essential controls (S100): never squeezed, covered or off the window. With a window or the File
    // page open, only its own are looked at: everything under it is covered by design
    // (a window opened over the File page is on top of it)
    const top = Array.from(doc.querySelectorAll('dialog[open]')).filter((d) => d.matches(':modal')).pop() ?? doc.querySelector('#backstage:not([hidden])') ?? null;
    for (const sel of ESSENTIAL) {
        for (const el of Array.from(doc.querySelectorAll(sel))) {
            if (el.closest('[hidden], dialog:not([open]), .menu, .flyout, .popup-menu'))
                continue;
            if (top ? !top.contains(el) : el.closest('#backstage'))
                continue;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || !el.getClientRects().length)
                continue;
            const r = el.getBoundingClientRect();
            if (r.width < 12 || r.height < 12) {
                add(el, 'S100', `Essential control squeezed to ${Math.round(r.width)} × ${Math.round(r.height)} px`);
                continue;
            }
            if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) {
                add(el, 'S100', 'Essential control runs off the window');
                continue;
            }
            for (const x of [r.left + 3, r.left + r.width / 2, r.right - 3]) {
                const hit = doc.elementsFromPoint(x, r.top + r.height / 2).find((h) => !h.closest('.uii'));
                if (hit && hit !== el && !el.contains(hit)) {
                    add(el, 'S100', 'Essential control covered by something else');
                    break;
                }
            }
        }
    }
    return out;
}
/** A field's tooltip, label and placeholder checked for British spellings. */
function spellAttrs(el, add) {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(attr);
        if (v)
            for (const w of britishIn(v))
                add(el, SPELL, `British spelling “${w}” in its ${attr === 'title' ? 'tooltip' : attr}`);
    }
}
/**
 * The copied list, numbered as the marks are; a part gone from the window since the check (a menu
 * closed) keeps its number and says so.
 */
export function problemsText(problems, context) {
    if (!problems.length)
        return `${context}\n\nNo style problems found.`;
    return `${context}\n\n${problems.map((p, i) => `${i + 1}. [${p.rule}] ${p.text}\n   ${p.el.isConnected ? describe(p.el) : '(no longer in the window: check again to see it)'}`).join('\n')}`;
}
export class StyleCheck {
    hooks;
    root = null;
    layer;
    count;
    problems = [];
    raf = 0;
    host = null;
    unown = () => { };
    constructor(hooks) {
        this.hooks = hooks;
    }
    get on() { return this.root !== null; }
    get list() { return this.problems; }
    toggle() { if (this.on)
        this.stop();
    else
        this.start(); }
    start() {
        if (this.root)
            return;
        const root = document.createElement('div');
        root.id = 'style-check';
        root.className = 'uii stc';
        this.layer = document.createElement('div');
        this.layer.className = 'anw-layer';
        const bar = document.createElement('div');
        // at the bottom, clear of the document tabs and the ribbon it checks
        bar.className = 'anw-bar stc-bar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Style Check');
        const title = document.createElement('span');
        title.className = 'anw-title';
        title.textContent = 'Style Check';
        this.count = document.createElement('span');
        this.count.className = 'anw-count';
        bar.append(title, toolInfo('Marks what breaks the style guide in the window as it is now: text cut off, essential controls squeezed, covered or off the window (S100), British spellings, commands not in Title Case (S70), and type sizes or corners off the tokens (S44). Hover a mark for the problem. Open a menu or window and Check Again to look at it too. Esc finishes.', 'uii-info'), this.count, btn('Check Again', 'Look at the window again (after opening a menu, a window or another tab)', () => this.scan()), btn('Copy List', 'Copy the numbered list of problems, each with the part it is in', () => this.hooks.copy(problemsText(this.problems, this.hooks.context())), true), btn('Done', 'Stop checking (Esc)', () => this.stop()));
        root.append(this.layer, bar);
        this.root = root;
        // the bar's own clicks work but go no further (src/ui/dev-capture.ts); the rest of the window
        // works as usual, so menus and windows can be opened to check them
        this.unown = ownRoot(root);
        this.host = keepOnTop(root);
        // the marks follow their parts every frame (a panel opening or the ribbon folding moves them)
        const follow = () => { if (!this.root)
            return; this.place(); this.raf = requestAnimationFrame(follow); };
        this.raf = requestAnimationFrame(follow);
        this.scan();
    }
    stop() {
        if (!this.root)
            return;
        cancelAnimationFrame(this.raf);
        this.host?.disconnect();
        this.host = null;
        closeTips(this.root);
        this.unown();
        this.root.remove();
        this.root = null;
        this.problems = [];
        this.hooks.onStop?.();
    }
    /**
     * Style Check's keys (main.ts calls this before the app's own handlers). The window stays usable
     * while checking, so only Esc is taken: menus and windows can be opened and checked again.
     */
    handleKey(e) {
        if (!this.root || e.type !== 'keydown' || e.key !== 'Escape')
            return false;
        // whatever Esc would close or cancel first (a menu, a window, the File page, a tip, typing,
        // a drawing under way) gets it, as Esc always does; only then does it finish the check
        if (escapeIsTaken())
            return false;
        e.preventDefault();
        e.stopPropagation();
        this.stop();
        return true;
    }
    scan() {
        if (!this.root)
            return;
        this.problems = findProblems();
        this.count.textContent = this.problems.length === 1 ? '1 problem' : `${this.problems.length} problems`;
        this.layer.replaceChildren(...this.problems.map((p, i) => {
            const mark = document.createElement('div');
            mark.className = 'stc-mark';
            const num = document.createElement('span');
            num.className = 'stc-num';
            num.textContent = String(i + 1);
            num.title = `${p.rule}: ${p.text}`;
            mark.append(num);
            return mark;
        }));
        this.place();
    }
    place() {
        const marks = Array.from(this.layer.children);
        this.problems.forEach((p, i) => {
            const m = marks[i];
            if (!m)
                return;
            const r = p.el.getBoundingClientRect();
            m.hidden = !p.el.isConnected || (r.width === 0 && r.height === 0 && isLaidOut());
            Object.assign(m.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
        });
    }
}
/** Something open or under way that Esc closes or cancels before it finishes Style Check. */
function escapeIsTaken() {
    if (document.querySelector(`dialog[open], .menu:not([hidden]), .flyout:not([hidden]), .popup-menu:not([hidden]), ${TIP_SHOWING}, #backstage:not([hidden])`))
        return true;
    const a = document.activeElement;
    return !!a && a !== document.body && (a.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || a.closest('[contenteditable="true"]') !== null);
}
function btn(text, title, run, primary = false) {
    return toolButton(primary ? 'uii-btn uii-primary' : 'uii-btn', text, title, run);
}
