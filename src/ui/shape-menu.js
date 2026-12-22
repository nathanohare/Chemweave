// Insert > Shapes and Insert > Icons in Slides and Documents: the Design mode's library (basic
// shapes, block arrows, flowchart, callouts, lab glassware; and the icons) in a drop-down under the button.
import { DesignLibrary } from './design-panel';
export class ShapeMenu {
    pop;
    lib;
    pick = () => { };
    /** Where the keys went before the menu opened (a document's caret): Escape goes back there. */
    back = null;
    /** The button it was opened from: pressing it again closes the menu (its click does that), so the press alone leaves it open. */
    anchor = null;
    close = (e) => {
        if (e instanceof KeyboardEvent) {
            if (e.key !== 'Escape')
                return;
            // Escape only closes the menu: it doesn't also reach the page underneath
            e.preventDefault();
            e.stopPropagation();
            this.hide();
            if (this.back instanceof HTMLElement && this.back.isConnected)
                this.back.focus({ preventScroll: true });
        }
        else if (!this.pop.contains(e.target) && !this.anchor?.contains(e.target))
            this.hide();
    };
    constructor() {
        this.pop = document.createElement('div');
        this.pop.className = 'shape-pop';
        this.pop.hidden = true;
        this.pop.setAttribute('role', 'dialog');
        this.pop.setAttribute('aria-label', 'Shapes and icons');
        const body = document.createElement('div');
        this.pop.append(body);
        document.body.append(this.pop);
        this.lib = new DesignLibrary(body, (id) => { this.hide(); this.pick(id); });
    }
    get shown() { return !this.pop.hidden; }
    /**
     * Show the shapes (or the icons) under `button`; `pick` gets the one clicked. `tip` says what happens
     * next. `doc`: opened from a document, whose menu leaves a little more room around each choice.
     */
    show(button, tip, pick, tab = 'shapes', doc = false) {
        if (this.shown) {
            this.hide();
            return;
        }
        this.pick = pick;
        this.pop.classList.toggle('shape-pop-doc', doc);
        // (only a real button toggles: a fallback place, such as the strip of ribbon tabs, must not keep the menu open for a click on a tab)
        this.anchor = button instanceof HTMLButtonElement ? button : null;
        this.back = document.activeElement;
        // shown first: the library draws its pictures only once it can be seen
        this.pop.hidden = false;
        this.lib.showTab(tab);
        const p = this.pop.querySelector('.dl-head p');
        if (p)
            p.textContent = tip;
        const r = button.getBoundingClientRect();
        const w = this.pop.offsetWidth;
        this.pop.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`;
        this.pop.style.top = `${r.bottom + 4}px`;
        this.lib.focusSearch();
        // after this click has finished
        setTimeout(() => { addEventListener('pointerdown', this.close, true); addEventListener('keydown', this.close, true); });
    }
    hide() {
        this.pop.hidden = true;
        removeEventListener('pointerdown', this.close, true);
        removeEventListener('keydown', this.close, true);
    }
}
