// Insert > Shapes and Insert > Icons in Slides and Documents: the Design mode's library (basic
// shapes, block arrows, flowchart, callouts, lab glassware; and the icons) in a drop-down under the button.

import { DesignLibrary, type LibraryTab } from './design-panel';
import { popTop } from './popup-host';

export class ShapeMenu {
  private pop: HTMLDivElement;
  private lib: DesignLibrary;
  private pick: (id: string) => void = () => {};
  /** Where the keys went before the menu opened (a document's caret): Escape goes back there. */
  private back: Element | null = null;
  /** The button it was opened from: pressing it again closes the menu (its click does that), so the press alone leaves it open. */
  private anchor: HTMLElement | null = null;
  private close = (e: Event) => {
    if (e instanceof KeyboardEvent) {
      if (e.key !== 'Escape') return;
      // Escape only closes the menu: it doesn't also reach the page underneath
      e.preventDefault();
      e.stopPropagation();
      this.hide();
      if (this.back instanceof HTMLElement && this.back.isConnected) this.back.focus({ preventScroll: true });
    } else if (!this.pop.contains(e.target as Node) && !this.anchor?.contains(e.target as Node)) this.hide();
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
    this.lib = new DesignLibrary(body, (id) => { this.hide(); this.pick(id); }, () => this.keepInside());
  }

  /** What the menu was opened under, once it has its place. */
  private under: DOMRect | null = null;

  /** Place the menu again when it has grown past the bottom of the window (the icons load after it opens). */
  private keepInside(): void {
    if (!this.under || this.pop.hidden) return;
    if (parseFloat(this.pop.style.top) + this.pop.offsetHeight > innerHeight - 8) this.pop.style.top = `${popTop(this.under, this.pop.offsetHeight)}px`;
  }

  get shown(): boolean { return !this.pop.hidden; }

  /**
   * Show the shapes (or the icons) under `button`; `pick` gets the one clicked. `tip` says what happens
   * next. `doc`: opened from a document, whose menu leaves a little more room around each choice.
   */
  show(button: HTMLElement, tip: string, pick: (id: string) => void, tab: LibraryTab = 'shapes', doc = false): void {
    if (this.shown) { this.hide(); return; }
    this.pick = pick;
    this.pop.classList.toggle('shape-pop-doc', doc);
    // (only a real button toggles: a fallback place, such as the strip of ribbon tabs, must not keep the menu open for a click on a tab)
    this.anchor = button instanceof HTMLButtonElement ? button : null;
    this.back = document.activeElement;
    // shown first: the library draws its pictures only once it can be seen
    this.under = null;
    this.pop.hidden = false;
    this.lib.showTab(tab);
    const p = this.pop.querySelector('.dl-head p');
    if (p) p.textContent = tip;
    const r = button.getBoundingClientRect();
    const w = this.pop.offsetWidth;
    this.pop.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 4))}px`;
    this.pop.style.top = `${popTop(r, this.pop.offsetHeight)}px`;
    this.under = r;
    this.lib.focusSearch();
    // after this click has finished
    setTimeout(() => { addEventListener('pointerdown', this.close, true); addEventListener('keydown', this.close, true); });
  }

  hide(): void {
    this.pop.hidden = true;
    removeEventListener('pointerdown', this.close, true);
    removeEventListener('keydown', this.close, true);
  }
}
