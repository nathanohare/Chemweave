// The Draw tab in Document and Spreadsheet modes: the Pen, the Highlighter, the Eraser and Lasso
// Select over a page or a sheet's cells. The drawing area has its own (editor.ts); both make the
// same lines of ink (design/ink.ts) with the same pens. Everything here is in points.

import type { Rect, Vec } from '../geom';
import { insidePolygon } from '../chem/label-align';
import { lineNear, thinLine, type InkLook, type InkPen, type Stroke } from '../design/ink';
import { inkCursor } from '../editor/cursors';

export type PageInkTool = InkPen | 'eraser' | 'lasso';

/** The pens and tool in use, which every mode shares. */
export interface InkPens {
  /** The Draw tab's tool picked (null for any other). */
  tool(): PageInkTool | null;
  /** The pen a stylus draws with whatever tool is picked (Pen Always Draws Ink), or null. */
  always(): InkPen | null;
  look(pen: InkPen): InkLook;
  /** Put the pen down (Esc). */
  stop(): void;
  /** The ink selected, or the look of it, changed: the Draw tab shows it. */
  changed(): void;
}

/** A line of ink on the page. */
export interface PageLine { id: number; pts: Vec[]; width: number }

/** The page or sheet drawn on. */
export interface PageInkHost {
  /** The part that scrolls, which takes the presses. */
  readonly el: HTMLElement;
  /** Whether it can be drawn on now (not a protected document, Read Mode or a dashboard). */
  ready(): boolean;
  /** Before a press at a point in the window: what was being typed is finished. */
  begin(clientX: number, clientY: number, tool: PageInkTool): void;
  /** Whether a line can start at a point in the window (on a page, not beside it). */
  on(clientX: number, clientY: number): boolean;
  /** A point in the window as a point on the page. */
  toPage(clientX: number, clientY: number): Vec;
  /** A point of the page in the window. */
  toClient(p: Vec): Vec;
  /** Pixels on screen to a point. */
  scale(): number;
  lines(): PageLine[];
  add(s: Stroke): void;
  remove(ids: number[]): void;
  move(ids: number[], dx: number, dy: number): void;
  recolor(ids: number[], patch: Partial<InkLook>): void;
  lookOf(id: number): { pen: InkPen; look: InkLook } | null;
  /** Show some lines moved, or not at all, while they are dragged or rubbed out (null: as they are). */
  preview(p: InkPreview | null): void;
  zoom(factor: number, clientX: number, clientY: number): void;
}

export interface InkPreview { ids: ReadonlySet<number>; dx: number; dy: number; hide?: boolean }

type Press =
  | { kind: 'draw'; pen: InkPen; pts: Vec[]; seen: Vec[] }
  | { kind: 'erase'; ids: Set<number>; lines: PageLine[]; last: Vec }
  | { kind: 'loop'; seen: Vec[]; pts: Vec[] }
  | { kind: 'move'; from: Vec; dx: number; dy: number };

export class PageInk {
  /** The lines Lasso Select chose. */
  readonly selected = new Set<number>();
  private press: (Press & { id: number }) | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private fingers = new Map<number, Vec>();
  /** A stylus has been used: fingers only move the page from then on, as on the drawing area. */
  private penSeen = false;
  private asked = 0;

  constructor(private host: PageInkHost, private pens: InkPens) {
    const el = host.el, root = el.parentElement ?? el;
    // (on the way down to the page, before the page's own listeners)
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => boolean) =>
      root.addEventListener(type, (e) => {
        // (the page's keys come from the hidden box it is typed in)
        const t = e.target as HTMLElement;
        if (!(el.contains(t) || (type === 'keydown' && t.matches?.('.doc-input'))) || !fn(e)) return;
        e.stopImmediatePropagation();
        e.preventDefault();
      }, { capture: true, passive: false });
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e, false));
    on('pointercancel', (e) => this.up(e, true));
    on('pointerover', (e) => { if (e.pointerType !== 'mouse') this.touchAction(e.pointerType); return false; });
    on('dblclick', () => this.tool() !== null);
    // (a stylus writing doesn't open the menu by being held still)
    on('contextmenu', () => this.press !== null);
    on('keydown', (e) => this.key(e));
    // (an Apple Pencil's stroke never scrolls the page: Safari reads touch-action too early for a pen with no hover)
    on('touchstart', (e) => this.drawsWith('pen') && [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus') && e.cancelable);
    el.addEventListener('scroll', () => this.paint());
  }

  /** The tool as things are here. */
  private tool(): PageInkTool | null { return this.host.ready() ? this.pens.tool() : null; }
  private drawsWith(pointer: string): boolean { return this.host.ready() && (this.pens.tool() !== null || (pointer === 'pen' && this.pens.always() !== null)); }

  private touchAction(pointer: string): void {
    this.host.el.style.touchAction = this.drawsWith(pointer) ? 'none' : '';
  }

  /** The tool changed, or another page shows. */
  refresh(): void {
    if (this.pens.tool() !== 'lasso') this.clear();
    this.touchAction('');
    if (this.pens.tool() === null) this.host.el.style.cursor = '';
  }

  /** Nothing selected any more. */
  clear(): void {
    if (this.selected.size) { this.selected.clear(); this.pens.changed(); }
    this.paint();
  }

  /** The page changed: lines gone from it are selected no longer. */
  update(): void {
    if (!this.selected.size) return;
    const there = new Set(this.host.lines().map((l) => l.id));
    const gone = [...this.selected].filter((id) => !there.has(id));
    for (const id of gone) this.selected.delete(id);
    if (gone.length) this.pens.changed();
    this.paint();
  }

  private toolFor(e: PointerEvent): PageInkTool | null {
    if (!this.host.ready()) return null;
    // (the eraser end of a stylus, whatever tool is picked)
    if (e.pointerType === 'pen' && (e.button === 5 || (e.button === 0 && (e.buttons & 32) !== 0))) return 'eraser';
    if (e.button !== 0) return null;
    return this.pens.tool() ?? (e.pointerType === 'pen' ? this.pens.always() : null);
  }

  private inside(e: PointerEvent): boolean {
    const r = this.host.el.getBoundingClientRect();
    return e.clientX - r.left < this.host.el.clientWidth && e.clientY - r.top < this.host.el.clientHeight;
  }

  private down(e: PointerEvent): boolean {
    // (its end was never told: it ends here, and this press is a new one)
    if (this.press && (e.pointerId === this.press.id || e.pointerType === 'pen')) this.finish(this.press, false);
    // (another pointer while one draws: a palm beside a pen does nothing, and a second finger turns the first's line into a pinch)
    if (this.press) {
      if (e.pointerType !== 'touch' || this.fingers.size !== 1) return true;
      this.drop();
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return true;
    }
    if (this.fingers.size && e.pointerType === 'touch') { this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); return true; }
    const tool = this.toolFor(e);
    if (!tool || !this.inside(e)) return false;
    if (e.pointerType === 'pen') { this.penSeen = true; this.fingers.clear(); }
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.host.el.setPointerCapture?.(e.pointerId);
      if (this.penSeen) return true;
    }
    this.host.begin(e.clientX, e.clientY, tool);
    this.host.el.setPointerCapture?.(e.pointerId);
    if (tool !== 'eraser' && tool !== 'lasso' && !this.host.on(e.clientX, e.clientY)) return true;
    const p = this.host.toPage(e.clientX, e.clientY), at = { x: e.clientX, y: e.clientY };
    const id = e.pointerId;
    if (tool === 'eraser') {
      this.press = { id, kind: 'erase', ids: new Set(), lines: this.host.lines(), last: p };
      this.rub(this.press, p);
    } else if (tool === 'lasso') {
      const box = this.box();
      const m = 4 / this.host.scale();
      if (box && p.x >= box.x1 - m && p.x <= box.x2 + m && p.y >= box.y1 - m && p.y <= box.y2 + m) this.press = { id, kind: 'move', from: p, dx: 0, dy: 0 };
      else { this.clear(); this.press = { id, kind: 'loop', pts: [p], seen: [at] }; }
    } else this.press = { id, kind: 'draw', pen: tool, pts: [p], seen: [at] };
    this.paint();
    return true;
  }

  private move(e: PointerEvent): boolean {
    if (e.pointerType === 'touch' && this.fingers.has(e.pointerId) && !this.press) { this.pan(e); return true; }
    const d = this.press;
    if (!d) {
      const tool = this.tool();
      if (!tool || e.buttons) return false;
      this.host.el.style.cursor = this.cursor(tool, e);
      return true;
    }
    if (e.pointerId !== d.id) return true;
    const all = e.getCoalescedEvents?.() ?? [];
    for (const q of all.length ? all : [e]) {
      const at = { x: q.clientX, y: q.clientY }, p = this.host.toPage(q.clientX, q.clientY);
      if (d.kind === 'erase') {
        const step = 6 / this.host.scale(), n = Math.min(200, Math.ceil(Math.hypot(p.x - d.last.x, p.y - d.last.y) / step));
        for (let i = 1; i <= n; i++) this.rub(d, { x: d.last.x + ((p.x - d.last.x) * i) / n, y: d.last.y + ((p.y - d.last.y) * i) / n });
        d.last = p;
      } else if (d.kind === 'move') { d.dx = p.x - d.from.x; d.dy = p.y - d.from.y; }
      else {
        const was = d.seen[d.seen.length - 1];
        if (Math.hypot(at.x - was.x, at.y - was.y) < 0.5) continue;
        d.seen.push(at);
        d.pts.push(p);
      }
    }
    if (d.kind === 'move') this.host.preview({ ids: this.selected, dx: d.dx, dy: d.dy });
    this.paint();
    return true;
  }

  private up(e: PointerEvent, cancelled: boolean): boolean {
    const finger = this.fingers.delete(e.pointerId);
    const d = this.press;
    if (!d) return finger;
    if (e.pointerId !== d.id) return true;
    // (where it was let go is part of the line; a press the system took away says no place)
    if (!cancelled) this.move(e);
    this.finish(d, cancelled);
    return true;
  }

  private finish(d: Press, cancelled: boolean): void {
    this.press = null;
    this.host.preview(null);
    if (d.kind === 'draw') {
      const look = this.pens.look(d.pen);
      this.host.add({ tool: d.pen, ...look, pts: thinLine(d.pts, 0.15 / this.host.scale()) });
    } else if (d.kind === 'erase') { if (d.ids.size) this.host.remove([...d.ids]); }
    else if (d.kind === 'move') { if (!cancelled && Math.hypot(d.dx, d.dy) * this.host.scale() >= 2) this.host.move([...this.selected], d.dx, d.dy); }
    else if (!cancelled) this.choose(d.pts);
    this.paint();
  }

  /** Lasso Select: the lines with more than half their points in the loop; a click takes the line under it. */
  private choose(loop: Vec[]): void {
    const near = 5 / this.host.scale();
    const small = loop.every((p) => Math.hypot(p.x - loop[0].x, p.y - loop[0].y) < near);
    for (const l of this.host.lines()) {
      const got = small ? lineNear(l.pts, l.width, loop[0], near) : l.pts.filter((p) => insidePolygon(p, loop)).length * 2 > l.pts.length;
      if (got) this.selected.add(l.id);
    }
    if (this.selected.size) this.pens.changed();
  }

  private rub(d: Extract<Press, { kind: 'erase' }>, p: Vec): void {
    const near = 5 / this.host.scale();
    let some = false;
    for (const l of d.lines) if (!d.ids.has(l.id) && lineNear(l.pts, l.width, p, near)) { d.ids.add(l.id); some = true; }
    if (some) this.host.preview({ ids: d.ids, dx: 0, dy: 0, hide: true });
  }

  /** The press ends with nothing done. */
  private drop(): void {
    this.press = null;
    this.host.preview(null);
    this.paint();
  }

  private pan(e: PointerEvent): void {
    const was = this.fingers.get(e.pointerId)!, now = { x: e.clientX, y: e.clientY };
    const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
    this.fingers.set(e.pointerId, now);
    const n = this.fingers.size;
    this.host.el.scrollBy(-(now.x - was.x) / n, -(now.y - was.y) / n);
    if (!other || n !== 2) return;
    const a = Math.hypot(was.x - other.x, was.y - other.y), b = Math.hypot(now.x - other.x, now.y - other.y);
    if (a > 20 && b > 20 && Math.abs(b - a) > 0.01) this.host.zoom(b / a, (now.x + other.x) / 2, (now.y + other.y) / 2);
  }

  private key(e: KeyboardEvent): boolean {
    if (e.key === 'Escape') {
      if (this.press) { this.drop(); return true; }
      if (this.selected.size) { this.clear(); return true; }
      if (this.tool() === null) return false;
      this.pens.stop();
      return true;
    }
    if (!this.selected.size || !this.host.ready()) return false;
    const ids = [...this.selected];
    if (e.key === 'Delete' || e.key === 'Backspace') { this.clear(); this.host.remove(ids); return true; }
    const step = (e.shiftKey ? 7.5 : 0.75);
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (!by[e.key] || e.ctrlKey || e.metaKey || e.altKey) return false;
    this.host.move(ids, ...by[e.key]);
    this.paint();
    return true;
  }

  private cursor(tool: PageInkTool, e: PointerEvent): string {
    if (tool === 'eraser') return inkCursor(null);
    if (tool !== 'lasso') { const l = this.pens.look(tool); return inkCursor({ color: l.color, size: l.width * this.host.scale() }); }
    const b = this.box(), p = this.host.toPage(e.clientX, e.clientY);
    return b && p.x >= b.x1 && p.x <= b.x2 && p.y >= b.y1 && p.y <= b.y2 ? 'move' : 'crosshair';
  }

  /** The box round the ink selected. */
  private box(): Rect | null {
    if (!this.selected.size) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const l of this.host.lines()) {
      if (!this.selected.has(l.id)) continue;
      for (const p of l.pts) { x1 = Math.min(x1, p.x - l.width / 2); y1 = Math.min(y1, p.y - l.width / 2); x2 = Math.max(x2, p.x + l.width / 2); y2 = Math.max(y2, p.y + l.width / 2); }
    }
    return x1 <= x2 ? { x1, y1, x2, y2 } : null;
  }

  /** What is being drawn, the loop, and the frame round the ink selected: over the page, once a frame. */
  private paint(): void {
    if (this.asked) return;
    if (!this.canvas && !this.press && !this.selected.size) return;
    this.asked = requestAnimationFrame(() => { this.asked = 0; this.paintNow(); });
  }

  private paintNow(): void {
    const d = this.press, el = this.host.el, box = this.box();
    if (!d && !box) { this.canvas?.remove(); this.canvas = null; return; }
    const c = this.canvas ??= Object.assign(document.createElement('canvas'), { className: 'page-ink' });
    if (!c.isConnected) (el.parentElement ?? el).append(c);
    const r = el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    c.style.width = `${el.clientWidth}px`;
    c.style.height = `${el.clientHeight}px`;
    const base = c.offsetParent?.getBoundingClientRect();
    c.style.left = `${r.left - (base?.left ?? 0)}px`;
    c.style.top = `${r.top - (base?.top ?? 0)}px`;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.setTransform(dpr, 0, 0, dpr, -r.left * dpr, -r.top * dpr);
    const accent = getComputedStyle(el).getPropertyValue('--accent').trim() || '#2f6fdf';
    if (d?.kind === 'draw') {
      const look = this.pens.look(d.pen);
      ctx.globalAlpha = 1 - look.transparency;
      ctx.strokeStyle = look.color;
      ctx.lineWidth = look.width * this.host.scale();
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(d.seen[0].x, d.seen[0].y);
      // (a dot is the shortest of lines, which its round ends make a dot)
      if (d.seen.length === 1) ctx.lineTo(d.seen[0].x + 0.01, d.seen[0].y);
      for (const p of d.seen) ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    if (d?.kind === 'loop') {
      ctx.beginPath();
      d.seen.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    }
    if (box) {
      const by = d?.kind === 'move' ? d : { dx: 0, dy: 0 };
      const a = this.host.toClient({ x: box.x1 + by.dx, y: box.y1 + by.dy }), b = this.host.toClient({ x: box.x2 + by.dx, y: box.y2 + by.dy });
      ctx.strokeRect(a.x - 3, a.y - 3, b.x - a.x + 6, b.y - a.y + 6);
    }
  }

  /** What the Draw tab's options are for here: the ink selected (null: the pen). */
  now(): { pen: InkPen; look: InkLook } | null {
    const first = this.selected.values().next().value;
    return first === undefined ? null : this.host.lookOf(first);
  }

  /** The Draw tab's options changed: true when they were for the ink selected here. */
  set(patch: Partial<InkLook>): boolean {
    if (!this.selected.size || !this.host.ready()) return false;
    this.host.recolor([...this.selected], patch);
    this.paint();
    return true;
  }
}
