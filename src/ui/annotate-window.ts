/**
 * Developer ▸ Annotate Window: mark parts of the window with numbered boxes that name themselves
 * (with the names Inspect Element uses), add a note to each, and copy the list as text. The boxes stay
 * on screen, so a screenshot taken with the system's own tool (Windows+Shift+S, Shift+Command+4)
 * carries the same numbers as the copied list.
 */
import { infoIcon } from './info-tip';
import { POINTER_EVENTS, classify, describe, keepOnTop, shownName, snapToPart, swallowAppKey } from './ui-inspector';

export interface WindowNote {
  /** The part the box names. */
  el: Element;
  /** The box, relative to the part's top left, in CSS pixels; null when the box is the whole part. */
  box: { x: number; y: number; w: number; h: number } | null;
  note: string;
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
    const what = describe(n.el);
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
  private drag: { x: number; y: number; box: HTMLDivElement | null } | null = null;
  private raf = 0;
  private host: MutationObserver | null = null;
  constructor(private hooks: AnnotateHooks) {}

  get on(): boolean { return this.root !== null; }
  get list(): readonly WindowNote[] { return this.notes; }

  toggle(): void { if (this.on) this.stop(); else this.start(); }

  start(): void {
    if (this.root) return;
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
    const info = infoIcon('Drag a box, or click a part, to mark it; each mark is numbered and named. Type a note in its box. Take a screenshot with your system\'s own tool (Windows+Shift+S, or Shift+Command+4 on a Mac) to keep the picture, and Copy Notes for the matching list. Ctrl+Z removes the last mark; Esc finishes.', 'uii-info');
    this.count = document.createElement('span');
    this.count.className = 'anw-count';
    this.bar.append(title, info, this.count,
      btn('uii-btn', 'Clear', 'Remove every mark', () => this.clear()),
      btn('uii-btn uii-primary', 'Copy Notes', 'Copy the numbered list of marked parts and notes', () => this.copy()),
      btn('uii-btn', 'Done', 'Stop annotating (Esc)', () => this.stop()));
    root.append(this.layer, this.bar);
    // the bar's and notes' own clicks work, but go no further
    for (const t of POINTER_EVENTS) root.addEventListener(t, (e) => e.stopPropagation());
    this.root = root;
    this.host = keepOnTop(root);
    document.documentElement.classList.add('uii-on');
    for (const t of SWALLOW) window.addEventListener(t, this.swallow, true);
    window.addEventListener('pointerdown', this.down, true);
    window.addEventListener('pointermove', this.move, true);
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('scroll', this.redraw, true);
    window.addEventListener('resize', this.redraw);
    this.render();
  }

  stop(): void {
    if (!this.root) return;
    for (const t of SWALLOW) window.removeEventListener(t, this.swallow, true);
    window.removeEventListener('pointerdown', this.down, true);
    window.removeEventListener('pointermove', this.move, true);
    window.removeEventListener('pointerup', this.up, true);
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
    this.notes.push({ el, box, note });
    this.render();
    // ready to type the note
    this.layer.querySelector<HTMLInputElement>(`.anw-mark:last-child input`)?.focus();
  }

  clear(): void { this.notes = []; this.render(); }

  private copy(): void { this.hooks.copy(notesText(this.notes.filter((n) => n.el.isConnected), this.hooks.context())); }

  private mine(e: Event): boolean {
    const path = e.composedPath();
    return path.includes(this.bar) || path.some((n) => n instanceof Element && n.classList.contains('anw-note'));
  }

  private swallow = (e: Event): void => {
    if (this.mine(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  private down = (e: PointerEvent): void => {
    if (this.mine(e) || e.button !== 0) return;
    this.swallow(e);
    this.drag = { x: e.clientX, y: e.clientY, box: null };
  };

  private move = (e: PointerEvent): void => {
    if (!this.drag || this.mine(e)) return;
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

  private up = (e: PointerEvent): void => {
    const d = this.drag;
    if (!d || this.mine(e)) return;
    this.swallow(e);
    this.drag = null;
    d.box?.remove();
    const skip = (el: Element): boolean => !!this.root?.contains(el);
    const at = (px: number, py: number): Element[] => document.elementsFromPoint(px, py);
    if (!d.box) {
      const under = at(e.clientX, e.clientY).find((el) => !skip(el));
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
    if (e.key === 'Escape') { e.preventDefault(); if (typing) (e.target as HTMLElement).blur(); else this.stop(); return take(); }
    // a note's own keys (Ctrl+Z, Ctrl+A, Delete…) stay in the note
    if (typing) return take();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); this.notes.pop(); this.render(); return take(); }
    if (swallowAppKey(e)) { e.preventDefault(); return take(); }
    return false;
  }

  private redraw = (): void => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.place());
  };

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
      mark.hidden = !n.el.isConnected;
      const b = n.el.getBoundingClientRect();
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

function btn(cls: string, text: string, title: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = text; b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
  return b;
}
