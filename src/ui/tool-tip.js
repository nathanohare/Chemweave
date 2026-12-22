// The tooltip for a drawing tool's button: its name and hotkey first, as a small card beside the
// button; held there longer, the card opens out to what the tool does and the keys that change it
// (Alt, Shift, Ctrl…). It takes over from the browser's own one-line tip, which the button keeps
// for when this one is off.
/** How long the mouse rests on a button before the card shows (ms); once one shows, the next comes at once. */
const DELAY = 500;
/** How long it rests there before the card opens out to the details and keys (ms from first resting on it). */
export const LONG_HOVER = 1600;
export class ToolTip {
    content;
    mac;
    enabled = true;
    el;
    timer = 0;
    longTimer = 0;
    over = null;
    warm = 0;
    /** `content` gives the card for a button (it carries `data-tip-tool`), or null for none. */
    constructor(content, mac = false) {
        this.content = content;
        this.mac = mac;
        this.el = document.createElement('div');
        this.el.className = 'tool-tip';
        this.el.hidden = true;
        this.el.setAttribute('role', 'tooltip');
        this.el.id = 'tool-tip';
        document.body.append(this.el);
        document.addEventListener('pointerover', (e) => {
            if (e.pointerType === 'touch')
                return;
            // (a palette's corner arrow covers a quarter of its button: the tip is the button's)
            const el = e.target;
            const b = el.closest?.('[data-tip-tool]') ?? el.closest?.('.palette-wrap')?.querySelector(':scope > [data-tip-tool]') ?? null;
            if (b === this.over)
                return;
            this.leave();
            if (b && this.enabled)
                this.enter(b);
        });
        // a press, a key or a scroll puts it away
        for (const ev of ['pointerdown', 'keydown', 'wheel'])
            document.addEventListener(ev, () => this.leave(true), true);
        window.addEventListener('blur', () => this.leave(true));
    }
    enter(b) {
        this.over = b;
        // the browser's tip would show as well: kept aside while the mouse is on the button
        for (const x of this.titled(b))
            if (x.title) {
                x.dataset.tipTitle = x.title;
                x.removeAttribute('title');
            }
        const wait = performance.now() - this.warm < 800 ? 0 : DELAY;
        this.timer = window.setTimeout(() => this.show(b, false), wait);
        // the details only for a long rest on the one button (moving on starts again)
        this.longTimer = window.setTimeout(() => this.show(b, true), Math.max(LONG_HOVER, wait));
    }
    leave(now = false) {
        clearTimeout(this.timer);
        clearTimeout(this.longTimer);
        const b = this.over;
        for (const x of b ? this.titled(b) : [])
            if (x.dataset.tipTitle != null) {
                if (!x.title)
                    x.title = x.dataset.tipTitle;
                delete x.dataset.tipTitle;
            }
        if (b)
            b.removeAttribute('aria-describedby');
        if (!this.el.hidden)
            this.warm = now ? 0 : performance.now();
        this.el.hidden = true;
        this.over = null;
    }
    /** The button and its palette's corner arrow: their own tips wait while this one is up. */
    titled(b) {
        const more = b.parentElement?.classList.contains('palette-wrap') ? b.parentElement.querySelector(':scope > .more') : null;
        return more ? [b, more] : [b];
    }
    show(b, full) {
        if (!b.isConnected || this.over !== b)
            return;
        const c = this.content(b);
        if (!c)
            return;
        const esc = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
        const key = (k) => `<kbd>${esc(this.mac ? k.replace(/^Ctrl\b/, '⌘').replace(/^Alt\b/, '⌥') : k)}</kbd>`;
        const head = `<div class="tt-head"><span>${esc(c.name)}</span>${c.hotkey ? key(c.hotkey) : ''}</div>`;
        this.el.innerHTML = !full ? head : head
            + (c.body ? `<div class="tt-body">${esc(c.body)}</div>` : '')
            + (c.keys.length ? `<div class="tt-keys">${c.keys.map(([k, what]) => `${key(k)}<span>${esc(what)}</span>`).join('')}</div>` : '')
            + (c.more ? `<div class="tt-more">${esc(c.more)}</div>` : '');
        this.el.classList.toggle('short', !full);
        this.el.hidden = false;
        b.setAttribute('aria-describedby', this.el.id);
        // beside the button, on whichever side has room, kept on the screen
        const r = b.getBoundingClientRect(), w = this.el.offsetWidth, h = this.el.offsetHeight;
        const vw = window.innerWidth, vh = window.innerHeight;
        let x = r.right + 8, y = r.top - 4;
        if (x + w > vw - 4)
            x = r.left - w - 8;
        const below = x < 4;
        if (below) {
            x = Math.min(Math.max(4, r.left), vw - w - 4);
            y = r.bottom + 6;
        }
        if (y + h > vh - 4)
            y = below ? r.top - h - 6 : vh - h - 4;
        y = Math.max(4, y);
        this.el.style.left = `${Math.round(x)}px`;
        this.el.style.top = `${Math.round(y)}px`;
    }
}
