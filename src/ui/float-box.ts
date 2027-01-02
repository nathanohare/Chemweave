// A settings box that floats over the window, as Word's Paragraph and Styles boxes do: opened
// from the small corner button on a ribbon group, moved by its title bar, and closed with ×
// or Escape. Its pin button asks for it to go into the panel on the right instead.
import { dragPress } from './drag-press';
import { windowOpened } from './window-open';

/**
 * Where the room for a floating pane ends at the foot of the window: the top of the status bar
 * (the window's foot when it isn't shown), so a pane never covers it.
 */
export function windowFoot(): number {
  const bar = document.getElementById('status');
  const top = bar && bar.getClientRects().length ? bar.getBoundingClientRect().top : window.innerHeight;
  return Math.min(window.innerHeight, top > 0 ? top : window.innerHeight);
}

/** Panes told when the room above the status bar changes. */
const footWatchers = new Set<() => void>();
/** The status bar being watched (a new one is watched in its place). */
let barWatched: HTMLElement | null = null;
let barWatch: ResizeObserver | null = null;
/** The room for floating panes may have changed: the window was resized, the status bar came or went, or the top of the room did (modal-guard.ts). */
export function tellFoot(): void { for (const f of [...footWatchers]) f(); }

/**
 * Call `f` when the foot of the room for floating panes may have moved: the window was resized, or
 * the status bar was shown, hidden (Read Mode) or grew a line. Returns what stops it.
 */
export function onFootChange(f: () => void): () => void {
  if (!footWatchers.size) window.addEventListener('resize', tellFoot);
  footWatchers.add(f);
  const bar = document.getElementById('status');
  if (bar && bar !== barWatched && typeof ResizeObserver !== 'undefined') {
    barWatch ??= new ResizeObserver(tellFoot);
    barWatch.disconnect();
    barWatch.observe(bar);
    barWatched = bar;
  }
  return () => {
    footWatchers.delete(f);
    if (!footWatchers.size) window.removeEventListener('resize', tellFoot);
  };
}

/**
 * Put a floating window's top at `y`, or as near as keeps `least` px of it above the status bar;
 * what doesn't fit above the bar scrolls inside it. Returns where its top went.
 */
export function placeAboveFoot(el: HTMLElement, y: number, least: number): number {
  const foot = windowFoot();
  const top = Math.max(0, Math.min(y, foot - least));
  el.style.top = `${top}px`;
  el.style.maxHeight = `${Math.max(least, foot - top)}px`;
  return top;
}

/** The windows kept above the status bar now, each with what places it again. */
const keptAbove = new WeakMap<HTMLDialogElement, () => void>();

/**
 * Keep a window opened beside the work (`show()`, not a modal one) above the status bar until it
 * closes or is taken off the page. Call it once it shows. Its top is only written when the bar
 * needs it higher, and given back when there is room again: until then the window stands where its
 * style sheet (or the person) put it.
 */
export function keepAboveFoot(d: HTMLDialogElement, least = 120): void {
  const again = keptAbove.get(d);
  if (again) { again(); return; }
  // its top as it was before it was moved up, and as it was moved
  let up: { from: string; to: string } | null = null;
  const back = () => { if (up && d.style.top === up.to) d.style.top = up.from; up = null; };
  const keep = () => {
    if (!d.open || !d.isConnected) { stop(); return; }
    back();
    const foot = windowFoot(), from = d.style.top, y = d.getBoundingClientRect().top;
    const top = Math.max(0, Math.min(y, foot - least));
    if (top !== y) { d.style.top = `${top}px`; up = { from, to: d.style.top }; }
    d.style.maxHeight = `${Math.max(least, foot - top)}px`;
  };
  const off = onFootChange(keep);
  // (the close event comes a moment later: a window shown again by then is kept as before)
  const closed = () => { if (!d.open) stop(); };
  const stop = () => { off(); back(); d.removeEventListener('close', closed); keptAbove.delete(d); };
  d.addEventListener('close', closed);
  keptAbove.set(d, keep);
  keep();
}

export class FloatBox {
  readonly el: HTMLDivElement;
  readonly body: HTMLDivElement;
  private titleEl: HTMLSpanElement;
  /** Where it was left (kept while the app is open). */
  private at: { x: number; y: number } | null = null;
  private pinBtn: HTMLButtonElement;
  /** Pinned down the right side of the window (dock). */
  docked = false;
  /** Watches the room under the ribbon while pinned. */
  private underRibbon: ResizeObserver | null = null;

  /** `onClose` is told whenever it is closed (by ×, Esc or close()), for a window that must stop what it is doing. */
  constructor(title: string, private onPin: () => void, public onClose?: () => void) {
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
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.close(); }, true);
    this.wireDrag(head);
    document.body.append(this.el);
    // a smaller window (or a bigger interface size) keeps it inside, its body scrolling
    onFootChange(() => {
      if (!this.open) return;
      if (this.docked) this.stand();
      else if (this.at) this.place(this.at.x, this.at.y);
    });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  set title(t: string) {
    this.titleEl.textContent = t;
  }

  /** Show it, under `near` (a ribbon button, if it is showing) the first time, then where it was left. */
  show(near?: HTMLElement | null): void {
    this.el.hidden = false;
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    // (with no button to go under, at the right below the ribbon)
    let { x, y } = this.at ?? { x: window.innerWidth - w - 24, y: Math.max(120, (document.querySelector('main')?.getBoundingClientRect().top ?? 0) + 8) };
    const r = this.at ? null : near?.getBoundingClientRect();
    // (a button that isn't showing, as on another ribbon tab or in a closed menu, is nowhere: all zeros)
    if (r && (r.width || r.height)) {
      x = r.right - w;
      y = r.bottom + 6;
    }
    if (this.docked) this.stand();
    else this.place(x, y, w, h);
    windowOpened(this.el);
    const first = [...this.body.querySelectorAll<HTMLElement>('input, select, button')].find((x) => x.offsetParent !== null);
    first?.focus();
  }

  close(): void {
    const was = !this.el.hidden;
    this.el.hidden = true;
    if (was) this.onClose?.();
  }

  /**
   * Stand it down the right side of the window, under the ribbon (over the side panel), or let it
   * float again where it was.
   */
  dock(on: boolean): void {
    this.docked = on;
    this.el.classList.toggle('fb-docked', on);
    this.pinBtn.innerHTML = on ? PINNED_ICON : PIN_ICON;
    this.underRibbon?.disconnect();
    this.pinBtn.title = on ? 'Unpin: float it over the window again' : 'Pin to the right side of the window';
    if (on) {
      this.stand();
      // (the ribbon folded, changed to its other layout or to another mode's: its top goes with the ribbon's foot)
      const side = document.querySelector('main');
      if (side && typeof ResizeObserver !== 'undefined') {
        this.underRibbon ??= new ResizeObserver(() => { if (this.open && this.docked) this.stand(); });
        this.underRibbon.observe(side);
      }
    } else {
      this.el.style.bottom = '';
      if (this.at) this.place(this.at.x, this.at.y);
    }
  }

  /** Down the right side: from the ribbon to the status bar. */
  private stand(): void {
    const side = document.querySelector('main') ?? document.querySelector('aside');
    const top = side ? Math.max(0, side.getBoundingClientRect().top) : 0;
    this.el.style.left = '';
    this.el.style.top = `${top}px`;
    this.el.style.bottom = `${Math.max(0, window.innerHeight - windowFoot())}px`;
    this.el.style.maxHeight = '';
  }

  /** Move it to here (kept on screen and above the status bar), as if it had been left there. */
  moveTo(x: number, y: number): void {
    this.place(x, y);
  }

  private place(x: number, y: number, w = this.el.offsetWidth, h = this.el.offsetHeight): void {
    if (this.docked) return;
    x = Math.max(4, Math.min(x, window.innerWidth - w - 4));
    const foot = windowFoot();
    y = Math.max(4, Math.min(y, foot - Math.min(h, 120)));
    this.at = { x, y };
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
    // never past the bottom of the window, nor over the status bar: what doesn't fit scrolls
    this.el.style.maxHeight = `${Math.max(120, foot - y - 8)}px`;
  }

  /**
   * Let it be resized by its edges and corners (only by its left edge while docked), no smaller than `least`.
   * `done` is told the size it was left at.
   */
  resizable(least: { w: number; h: number }, done: (w: number, h: number) => void): void {
    this.el.classList.add('fb-sized');
    for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
      const grip = document.createElement('div');
      grip.className = `fb-grip fb-grip-${edge}`;
      grip.addEventListener('pointerdown', (e) => {
        if (!dragPress(e)) return;
        e.preventDefault();
        const r = this.el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
        grip.setPointerCapture(e.pointerId);
        const move = (m: PointerEvent) => {
          const dx = m.clientX - x0, dy = m.clientY - y0;
          // (the far edge stays where it is, and the one dragged inside the window and above the status bar)
          const w = edge.includes('e') ? Math.min(r.width + dx, window.innerWidth - r.left - 4) : edge.includes('w') ? Math.min(r.width - dx, r.right - 4) : r.width;
          const h = edge.includes('s') ? Math.min(r.height + dy, windowFoot() - r.top - 8) : edge.includes('n') ? Math.min(r.height - dy, r.bottom - 4) : r.height;
          const W = Math.max(least.w, w), H = Math.max(least.h, h);
          this.el.style.width = `${W}px`;
          if (this.docked) return;
          this.el.style.height = `${H}px`;
          this.place(edge.includes('w') ? r.right - W : r.left, edge.includes('n') ? r.bottom - H : r.top, W, H);
        };
        const up = () => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', up);
          grip.removeEventListener('pointercancel', up);
          try { grip.releasePointerCapture(e.pointerId); } catch { /* already let go */ }
          const now = this.el.getBoundingClientRect();
          done(now.width, this.docked ? 0 : now.height);
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
        grip.addEventListener('pointercancel', up);
      });
      this.el.append(grip);
    }
  }

  private wireDrag(head: HTMLElement): void {
    head.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, .info-icon') || !dragPress(e)) return;
      e.preventDefault();
      const r = this.el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => this.place(m.clientX - dx, m.clientY - dy);
      // (a pointer the system takes away, a touch gesture for one, ends the drag too)
      const up = () => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
        try { head.releasePointerCapture(e.pointerId); } catch { /* already let go */ }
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
