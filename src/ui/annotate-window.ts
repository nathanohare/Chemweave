/**
 * Developer ▸ Annotate Window: mark parts of the window with numbered boxes that name themselves
 * (with the names Inspect Element uses), add a note to each, and copy the list as text. The boxes stay
 * on screen, so a screenshot taken with the system's own tool (Windows+Shift+S, Shift+Command+4)
 * carries the same numbers as the copied list.
 */
import { onFirst, ownRoot, toolButton } from './dev-capture';
import { classify, closeTips, describe, keepOnTop, shownName, snapToPart, swallowAppKey, toolInfo } from './ui-inspector';
import { dragPress } from './drag-press';

export interface WindowNote {
  /** The part the box names. */
  el: Element;
  /** The box, relative to the part's top left, in CSS pixels; null when the box is the whole part. */
  box: { x: number; y: number; w: number; h: number } | null;
  note: string;
  /** How the part was described when marked, for when it has left the window since. */
  was?: string;
}

/**
 * The part a drawn box points at: the smallest named part under the box's center that holds most of
 * the box. A box drawn round two buttons names the group around them.
 */
export function partForBox(at: (x: number, y: number) => Element[], r: { left: number; top: number; width: number; height: number }, skip?: (el: Element) => boolean): Element | null {
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const under = at(cx, cy).find((el) => !skip?.(el));
  if (!under) return null;
  const area = Math.max(1, r.width * r.height);
  for (let e: Element | null = snapToPart(under); e && e !== e.ownerDocument.body; e = e.parentElement) {
    const b = e.getBoundingClientRect();
    const ix = Math.max(0, Math.min(b.right, r.left + r.width) - Math.max(b.left, r.left));
    const iy = Math.max(0, Math.min(b.bottom, r.top + r.height) - Math.max(b.top, r.top));
    // holds at least 80% of the box
    if ((ix * iy) / area >= 0.8) return snapToPart(e);
  }
  return snapToPart(under);
}

/** The copied text: one numbered line per box, with its note. */
export function notesText(notes: readonly WindowNote[], context: string): string {
  const lines = notes.map((n, i) => {
    // a part gone from the window (a menu closed) keeps its number and note, as it was described
    const what = n.el.isConnected || !n.was ? describe(n.el) : `${n.was} (no longer in the window)`;
    const part = n.box ? `An area of ${n.box.w} × ${n.box.h} px, ${n.box.x} px from the left and ${n.box.y} px from the top of: ${what}` : what;
    return `${i + 1}. ${part}${n.note.trim() ? `\n   Note: ${n.note.trim()}` : ''}`;
  });
  return `${context}\n\n${lines.join('\n')}`;
}

const DRAG = 4;

export interface AnnotateHooks {
  copy: (text: string) => void;
  /** "Chemweave 0.1.281, Canvas mode, window 1389 × 760": the first line of the copied text. */
  context: () => string;
  onStop?: () => void;
}

export class AnnotateWindow {
  private root: HTMLDivElement | null = null;
  private layer!: HTMLDivElement;
  private bar!: HTMLDivElement;
  private count!: HTMLSpanElement;
  private notes: WindowNote[] = [];
  /** The marks Clear took away, for Ctrl+Z. */
  private cleared: WindowNote[] | null = null;
  private drag: { x: number; y: number; box: HTMLDivElement | null } | null = null;
  private raf = 0;
  private host: MutationObserver | null = null;
  private off: (() => void)[] = [];
  private before: HTMLElement | null = null;
  constructor(private hooks: AnnotateHooks) {}

  get on(): boolean { return this.root !== null; }
  get list(): readonly WindowNote[] { return this.notes; }

  toggle(): void { if (this.on) this.stop(); else this.start(); }

  start(): void {
    if (this.root) return;
    this.before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = document.createElement('div');
    root.id = 'annotate-window';
    root.className = 'uii anw';
    this.layer = document.createElement('div');
    this.layer.className = 'anw-layer';
    this.bar = document.createElement('div');
    this.bar.className = 'anw-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Annotate Window');
    const title = document.createElement('span');
    title.className = 'anw-title';
    title.textContent = 'Annotate Window';
    const info = toolInfo('Drag a box, or click a part, to mark it; each mark is numbered and named. Type a note in its box. Take a screenshot with your system\'s own tool (Windows+Shift+S, or Shift+Command+4 on a Mac) to keep the picture, and Copy Notes for the matching list. Ctrl+Z removes the last mark; Esc finishes.', 'uii-info');
    this.count = document.createElement('span');
    this.count.className = 'anw-count';
    this.bar.append(title, info, this.count,
      btn('uii-btn', 'Clear', 'Remove every mark', () => this.clear()),
      btn('uii-btn uii-primary', 'Copy Notes', 'Copy the numbered list of marked parts and notes', () => this.copy()),
      btn('uii-btn', 'Done', 'Stop annotating (Esc)', () => this.stop()));
    root.append(this.layer, this.bar);
    this.root = root;
    this.host = keepOnTop(root);
    document.documentElement.classList.add('uii-on');
    // first of every handler (src/ui/dev-capture.ts): the bar's and notes' own clicks work but go no
    // further, and every press elsewhere (any button) is the tool's, never the app's
    this.off = [ownRoot(root), onFirst((e, inside) => {
      if (e.type === 'pointerdown') this.down(e as PointerEvent, inside);
      else if (e.type === 'pointermove') this.move(e as PointerEvent);
      else if (e.type === 'pointerup') this.up(e as PointerEvent);
      else if (e.type === 'pointercancel') this.cancel();
      else if (!inside && (SWALLOW as readonly string[]).includes(e.type)) this.swallow(e);
    })];
    // the marks follow their parts every frame: a panel that opens or a ribbon that folds moves
    // things without a scroll or a resize
    const follow = (): void => { if (!this.root) return; this.place(); this.raf = requestAnimationFrame(follow); };
    this.raf = requestAnimationFrame(follow);
    window.addEventListener('scroll', this.redraw, true);
    window.addEventListener('resize', this.redraw);
    this.render();
  }

  stop(): void {
    if (!this.root) return;
    closeTips(this.root);
    // the focus goes back where it was (a window being looked at), not lost with a note
    const hadFocus = this.root.contains(document.activeElement);
    if (hadFocus && this.before?.isConnected) this.before.focus({ preventScroll: true });
    this.before = null;
    for (const off of this.off) off();
    this.off = [];
    this.cancel();
    this.host?.disconnect();
    this.host = null;
    window.removeEventListener('scroll', this.redraw, true);
    window.removeEventListener('resize', this.redraw);
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.root = null;
    this.drag = null;
    // the marks are kept until Clear, so Done and back again finds them
    document.documentElement.classList.remove('uii-on');
    this.hooks.onStop?.();
  }

  /** Mark a part, or an area of it (used by the pointer, the tests and the screenshots). */
  add(el: Element, box: WindowNote['box'] = null, note = ''): void {
    // (described now, while it is in the window: a mark outlives its part, note and number kept)
    this.notes.push({ el, box, note, was: describe(el) });
    this.render();
    // ready to type the note
    this.layer.querySelector<HTMLInputElement>(`.anw-mark:last-child input`)?.focus();
  }

  /** Remove every mark; Ctrl+Z brings them back. */
  clear(): void {
    if (!this.notes.length) return;
    this.cleared = this.notes;
    this.notes = [];
    this.render();
  }

  private copy(): void { this.hooks.copy(notesText(this.notes, this.hooks.context())); }

  private swallow = (e: Event): void => {
    // (a touch's preventDefault on a passive window listener only warns; its pointer events are stopped)
    if (!e.type.startsWith('touch')) e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  private down = (e: PointerEvent, inside: boolean): void => {
    if (inside) return;
    // a right or middle press would open the app's menus or pan the drawing: it goes nowhere
    this.swallow(e);
    if (dragPress(e)) this.drag = { x: e.clientX, y: e.clientY, box: null };
  };

  private move = (e: PointerEvent): void => {
    if (!this.drag) return;
    // the button came up where no pointerup reached us (outside the window, say)
    if (e.buttons === 0) { this.cancel(); return; }
    this.swallow(e);
    const { x, y } = this.drag;
    if (!this.drag.box && Math.hypot(e.clientX - x, e.clientY - y) < DRAG) return;
    if (!this.drag.box) {
      this.drag.box = document.createElement('div');
      this.drag.box.className = 'anw-rubber';
      this.root?.append(this.drag.box);
    }
    Object.assign(this.drag.box.style, {
      left: `${Math.min(x, e.clientX)}px`, top: `${Math.min(y, e.clientY)}px`,
      width: `${Math.abs(e.clientX - x)}px`, height: `${Math.abs(e.clientY - y)}px`,
    });
  };

  private cancel = (): void => { this.drag?.box?.remove(); this.drag = null; };

  private up = (e: PointerEvent): void => {
    const d = this.drag;
    // (a drag that ends over the bar or a note still ends: the box is made or let go)
    if (!d) return;
    this.swallow(e);
    this.drag = null;
    d.box?.remove();
    const skip = (el: Element): boolean => !!this.root?.contains(el);
    const at = (px: number, py: number): Element[] => document.elementsFromPoint(px, py);
    if (!d.box) {
      // (the page behind everything is not a part)
      const under = at(e.clientX, e.clientY).find((el) => !skip(el) && el !== document.body && el !== document.documentElement);
      if (under) this.add(e.shiftKey ? under : snapToPart(under));
      return;
    }
    const r = { left: Math.min(d.x, e.clientX), top: Math.min(d.y, e.clientY), width: Math.abs(e.clientX - d.x), height: Math.abs(e.clientY - d.y) };
    const part = partForBox(at, r, skip);
    if (!part) return;
    const b = part.getBoundingClientRect();
    // a box that is nearly the whole part names the part; anything else keeps its own outline
    const whole = Math.abs(b.width - r.width) < 8 && Math.abs(b.height - r.height) < 8;
    this.add(part, whole ? null : { x: Math.round(r.left - b.left), y: Math.round(r.top - b.top), w: Math.round(r.width), h: Math.round(r.height) });
  };

  /**
   * Annotate Window's keys. main.ts calls this from a key handler registered before the app's own,
   * so typing a note never runs the app's shortcuts. True when it took the key.
   */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.root) return false;
    const take = (): true => { e.stopPropagation(); e.stopImmediatePropagation(); return true; };
    const typing = e.target instanceof HTMLInputElement && this.root.contains(e.target);
    if (e.type !== 'keydown') return typing ? take() : false;
    // Enter or Space on the tool's own button (Clear, Done, a mark's ×) works it, and goes no further
    if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLButtonElement && this.root.contains(e.target)) return take();
    // Esc finishes, from a note too (what was typed is kept)
    if (e.key === 'Escape') { e.preventDefault(); this.stop(); return take(); }
    const undoKey = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey;
    // in a note still empty (just made), Ctrl+Z takes the mark away; in one with text it undoes the
    // typing, like the note's other keys (Ctrl+A, Delete…), which stay in the note
    if (typing && !(undoKey && !(e.target as HTMLInputElement).value)) return take();
    if (undoKey) { e.preventDefault(); this.undo(); return take(); }
    if (swallowAppKey(e)) { e.preventDefault(); return take(); }
    return false;
  }

  /** Ctrl+Z: bring back what Clear took away, else remove the last mark. */
  private undo(): void {
    if (this.cleared && !this.notes.length) { this.notes = this.cleared; this.cleared = null; }
    else this.notes.pop();
    this.render();
  }

  // (scroll and resize move the marks at once; the frame loop in start() catches everything else)
  private redraw = (): void => { this.place(); };

  /** Build one mark per note: outline, number tag with the part's name, and its note box. */
  private render(): void {
    if (!this.root) return;
    this.count.textContent = this.notes.length === 1 ? '1 mark' : `${this.notes.length} marks`;
    this.layer.replaceChildren(...this.notes.map((n, i) => {
      const mark = document.createElement('div');
      mark.className = 'anw-mark';
      const box = document.createElement('div');
      box.className = 'anw-box';
      const tag = document.createElement('div');
      tag.className = 'anw-note';
      const num = document.createElement('span');
      num.className = 'anw-num';
      num.textContent = String(i + 1);
      const name = shownName(n.el);
      const label = document.createElement('span');
      label.className = 'anw-name';
      label.textContent = `${classify(n.el).name}${name ? ` “${name}”` : ''}`;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = n.note;
      input.placeholder = 'Note';
      input.setAttribute('aria-label', `Note ${i + 1}`);
      input.size = Math.max(8, Math.min(40, n.note.length + 1));
      input.addEventListener('input', () => { n.note = input.value; input.size = Math.max(8, Math.min(40, input.value.length + 1)); });
      const del = btn('anw-del', '×', 'Remove this mark', () => { this.notes.splice(this.notes.indexOf(n), 1); this.render(); });
      tag.append(num, label, input, del);
      mark.append(box, tag);
      return mark;
    }));
    this.place();
  }

  private place(): void {
    const marks = Array.from(this.layer.children) as HTMLElement[];
    this.notes.forEach((n, i) => {
      const mark = marks[i];
      if (!mark) return;
      const b = n.el.getBoundingClientRect();
      // a part gone or hidden (a menu shut) hides its mark, rather than drawing it at the top left
      mark.hidden = !n.el.isConnected || (b.width === 0 && b.height === 0 && isLaidOut());
      const r = n.box ? { left: b.left + n.box.x, top: b.top + n.box.y, width: n.box.w, height: n.box.h } : { left: b.left, top: b.top, width: b.width, height: b.height };
      const box = mark.firstElementChild as HTMLElement, tag = mark.lastElementChild as HTMLElement;
      Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      // the tag under the box, or above it at the bottom of the window
      const below = r.top + r.height + 3;
      tag.style.left = `${Math.max(2, Math.min(r.left, innerWidth - tag.offsetWidth - 2))}px`;
      tag.style.top = `${below + tag.offsetHeight > innerHeight - 2 ? Math.max(2, r.top - tag.offsetHeight - 3) : below}px`;
    });
  }
}

const SWALLOW = ['click', 'auxclick', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'dragstart', 'touchstart', 'touchend'] as const;

const btn = toolButton;

/** False in the tests' jsdom, which gives every element a size of 0. */
export function isLaidOut(): boolean { return document.documentElement.getBoundingClientRect().width > 0; }
