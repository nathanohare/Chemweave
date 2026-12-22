// A settings box that floats over the window, as Word's Paragraph and Styles boxes do: opened
// from the small corner button on a ribbon group, moved by its title bar, and closed with ×
// or Escape. Its pin button asks for it to go into the panel on the right instead.
import { dragPress } from './drag-press';
import { windowOpened } from './window-open';
/**
 * Where the room for a floating pane ends at the foot of the window: the top of the status bar
 * (the window's foot when it isn't shown), so a pane never covers it.
 */
export function windowFoot() {
    const bar = document.getElementById('status');
    const top = bar && bar.getClientRects().length ? bar.getBoundingClientRect().top : window.innerHeight;
    return Math.min(window.innerHeight, top > 0 ? top : window.innerHeight);
}
export class FloatBox {
    onPin;
    onClose;
    el;
    body;
    titleEl;
    /** Where it was left (kept while the app is open). */
    at = null;
    pinBtn;
    /** Pinned down the right side of the window (dock). */
    docked = false;
    /** `onClose` is told whenever it is closed (by ×, Esc or close()), for a window that must stop what it is doing. */
    constructor(title, onPin, onClose) {
        this.onPin = onPin;
        this.onClose = onClose;
        this.el = document.createElement('div');
        this.el.className = 'float-box';
        this.el.hidden = true;
        this.el.setAttribute('role', 'dialog');
        const head = document.createElement('div');
        head.className = 'fb-head';
        this.titleEl = document.createElement('span');
        this.titleEl.className = 'fb-title';
        this.titleEl.textContent = title;
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'fb-pin';
        pin.innerHTML = PIN_ICON;
        pin.title = 'Pin to the panel on the right (it stays there until you unpin it)';
        pin.addEventListener('click', () => this.onPin());
        this.pinBtn = pin;
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'fb-close';
        close.textContent = '×';
        close.title = 'Close (Esc)';
        close.addEventListener('click', () => this.close());
        head.append(this.titleEl, pin, close);
        this.body = document.createElement('div');
        this.body.className = 'fb-body';
        this.el.append(head, this.body);
        // before the fields, which keep their keys to themselves
        this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape')
            this.close(); }, true);
        this.wireDrag(head);
        document.body.append(this.el);
        // a smaller window (or a bigger interface size) keeps it inside, its body scrolling
        window.addEventListener('resize', () => { if (this.open && !this.docked && this.at)
            this.place(this.at.x, this.at.y); });
    }
    get open() {
        return !this.el.hidden;
    }
    set title(t) {
        this.titleEl.textContent = t;
    }
    /** Show it, under `near` (a ribbon button) the first time, then where it was left. */
    show(near) {
        this.el.hidden = false;
        const w = this.el.offsetWidth, h = this.el.offsetHeight;
        let { x, y } = this.at ?? { x: window.innerWidth - w - 24, y: 120 };
        if (!this.at && near) {
            const r = near.getBoundingClientRect();
            x = r.right - w;
            y = r.bottom + 6;
        }
        this.place(x, y, w, h);
        windowOpened(this.el);
        const first = [...this.body.querySelectorAll('input, select, button')].find((x) => x.offsetParent !== null);
        first?.focus();
    }
    close() {
        const was = !this.el.hidden;
        this.el.hidden = true;
        if (was)
            this.onClose?.();
    }
    /**
     * Stand it down the right side of the window, under the ribbon (over the side panel), or let it
     * float again where it was.
     */
    dock(on) {
        this.docked = on;
        this.el.classList.toggle('fb-docked', on);
        this.pinBtn.innerHTML = on ? PINNED_ICON : PIN_ICON;
        this.pinBtn.title = on ? 'Unpin: float it over the window again' : 'Pin to the right side of the window';
        if (on) {
            const side = document.querySelector('main') ?? document.querySelector('aside');
            const top = side ? Math.max(0, side.getBoundingClientRect().top) : 0;
            this.el.style.left = '';
            this.el.style.top = `${top}px`;
            this.el.style.maxHeight = '';
        }
        else if (this.at) {
            this.place(this.at.x, this.at.y);
        }
    }
    place(x, y, w = this.el.offsetWidth, h = this.el.offsetHeight) {
        if (this.docked)
            return;
        x = Math.max(4, Math.min(x, window.innerWidth - w - 4));
        const foot = windowFoot();
        y = Math.max(4, Math.min(y, foot - Math.min(h, 120)));
        this.at = { x, y };
        this.el.style.left = `${x}px`;
        this.el.style.top = `${y}px`;
        // never past the bottom of the window, nor over the status bar: what doesn't fit scrolls
        this.el.style.maxHeight = `${Math.max(120, foot - y - 8)}px`;
    }
    wireDrag(head) {
        head.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button, .info-icon') || !dragPress(e))
                return;
            e.preventDefault();
            const r = this.el.getBoundingClientRect();
            const dx = e.clientX - r.left, dy = e.clientY - r.top;
            head.setPointerCapture(e.pointerId);
            const move = (m) => this.place(m.clientX - dx, m.clientY - dy);
            // (a pointer the system takes away, a touch gesture for one, ends the drag too)
            const up = () => {
                head.removeEventListener('pointermove', move);
                head.removeEventListener('pointerup', up);
                head.removeEventListener('pointercancel', up);
                try {
                    head.releasePointerCapture(e.pointerId);
                }
                catch { /* already let go */ }
            };
            head.addEventListener('pointermove', move);
            head.addEventListener('pointerup', up);
            head.addEventListener('pointercancel', up);
        });
    }
}
/** A drawing pin (filled when pinned). */
export const PIN_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 1.5h4l-.6 4.2 2.6 2.3v1H9v5l-1 1-1-1v-5H4v-1l2.6-2.3z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
export const PINNED_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 1.5h4l-.6 4.2 2.6 2.3v1H9v5l-1 1-1-1v-5H4v-1l2.6-2.3z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
