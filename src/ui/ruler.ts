// The ruler above the pages (View > Ruler), as Word's: inches (or centimeters, as Settings ▸ Units says) from the left margin, the margins
// grey, and the paragraph's indents and tab stops to drag. The top triangle is the first line's
// indent, the bottom one the other lines' (the hanging indent), the box under it moves both, and
// the triangle at the right is the right indent. Click the ruler to put a tab stop there, of the
// kind the button at the left shows (left, centre, right or decimal: click it for the next);
// drag a tab stop to move it, or down off the ruler to take it away.

import type { ParaStyle, TabStop } from '../model';
import { DEFAULT_TAB, listPlaces } from '../text/layout';
import type { DocFile } from '../document/doc-file';
import { CM, INCH, defaultTabOf } from '../document/document';
import type { DocView } from './doc-view';
import { dragPress } from './drag-press';
import { lengthUnit, onLengthUnit } from './length-unit';

/** Where the paragraph the caret is in sits on screen. */
export interface RulerGeometry {
  /** The column's left and right edges, and the page's, in pixels across the ruler. */
  colLeft: number;
  colRight: number;
  pageLeft: number;
  pageRight: number;
  /** Pixels to a point. */
  zoom: number;
  para: ParaStyle;
  /** A list item: how far in from its indent its bullet or number is, and its text (points). */
  list?: { mark: number; text: number };
  /** How far apart the document's default tab stops are (points): DEFAULT_TAB when not given. */
  defaultTab?: number;
}

export interface RulerHost {
  geometry(): RulerGeometry | null;
  /** Change the selected paragraphs (one undo step). */
  setParas(patch: Partial<ParaStyle>, what: string): void;
  focus(): void;
}

/**
 * Where the paragraph the caret is in sits on screen in a document's view (Document mode's page,
 * and the SI's Live Preview), for the ruler.
 */
export function rulerGeometryOf(f: DocFile, view: Pick<DocView, 'toScreen' | 'zoom'>): RulerGeometry | null {
  const lay = f.layout();
  const c = f.ed.caret();
  const l = lay.text.lines[c.line];
  const p = lay.pages.find((pg) => c.line >= pg.first && c.line < pg.end) ?? lay.pages[0];
  if (!p) return null;
  const pg = p.setup;
  const y = l?.y ?? p.top;
  const sx = (x: number) => view.toScreen(x, y).x;
  const colL = l?.band?.[0] ?? p.x + pg.left;
  const colR = l?.band?.[1] ?? p.x + p.w - pg.right;
  const para = f.ed.currentPara();
  let list: RulerGeometry['list'];
  if (para.list && l) {
    // (the number is on the item's first line)
    let i = c.line;
    while (i > 0 && !lay.text.lines[i].marker && lay.text.lines[i - 1].para === l.para) i--;
    const first = lay.text.lines[i];
    list = listPlaces(para, first.marker?.size ?? first.size, first.marker?.w);
  }
  return { colLeft: sx(colL), colRight: sx(colR), pageLeft: sx(p.x), pageRight: sx(p.x + p.w), zoom: view.zoom, para, ...(list ? { list } : {}), defaultTab: defaultTabOf(f.t) };
}

/** Whether the ruler shows (kept in the settings); `changed` saves it. */
export { docRulerPrefs } from './mode-prefs';

const KINDS: TabStop['kind'][] = ['left', 'center', 'right', 'decimal'];
const KIND_MARK: Record<TabStop['kind'], string> = { left: 'L', center: '⊥', right: '⅃', decimal: '⊥.' };
const KIND_NAME: Record<TabStop['kind'], string> = { left: 'Left Tab', center: 'Center Tab', right: 'Right Tab', decimal: 'Decimal Tab' };
/** The unit's length in points, the parts its ticks divide it in, and where indents and tab stops land (hold Alt to place them freely): sixteenths of an inch, quarters of a centimeter. */
const scale = (): { major: number; parts: number; snap: number } =>
  (lengthUnit() === 'in' ? { major: INCH, parts: 8, snap: INCH / 16 } : { major: CM, parts: 4, snap: CM / 4 });
const H = 24;

type Grip = { kind: 'first' | 'hang' | 'left' | 'right' } | { kind: 'tab'; i: number };

export class Ruler {
  private canvas: HTMLCanvasElement;
  private kindBtn: HTMLButtonElement;
  private tabKind: TabStop['kind'] = 'left';
  /** `fresh`: the tab stop was put on the ruler by this press (so a press without a move still keeps it). */
  private drag: { grip: Grip; x: number; x0: number; moved: boolean; off: boolean; free: boolean; fresh: boolean } | null = null;
  private geo: RulerGeometry | null = null;

  constructor(readonly el: HTMLElement, private host: RulerHost) {
    this.canvas = document.createElement('canvas');
    this.kindBtn = document.createElement('button');
    this.kindBtn.type = 'button';
    this.kindBtn.className = 'ruler-tab-kind';
    this.showKind();
    this.kindBtn.addEventListener('mousedown', (e) => e.preventDefault());
    this.kindBtn.addEventListener('click', () => {
      this.tabKind = KINDS[(KINDS.indexOf(this.tabKind) + 1) % KINDS.length];
      this.showKind();
    });
    el.append(this.canvas, this.kindBtn);
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.moveTo(e));
    this.canvas.addEventListener('pointerup', (e) => this.up(e));
    // (the geometry is read again: a new tab stop that was never made is not left drawn)
    this.canvas.addEventListener('pointercancel', () => { this.drag = null; this.update(); });
    this.canvas.addEventListener('mousemove', (e) => { if (!this.drag) this.canvas.title = this.tipAt(e.offsetX, e.offsetY); });
    new ResizeObserver(() => this.paint()).observe(el);
    onLengthUnit(() => this.update());
  }

  get shown(): boolean {
    return !this.el.hidden;
  }

  set shown(on: boolean) {
    this.el.hidden = !on;
    if (on) this.update();
  }

  private showKind(): void {
    this.kindBtn.textContent = KIND_MARK[this.tabKind];
    this.kindBtn.title = `Tab Type: ${KIND_NAME[this.tabKind]} (click for the next type)`;
  }

  /** The caret moved, or the view scrolled or zoomed. */
  update(): void {
    if (this.el.hidden || this.drag) return;
    this.geo = this.host.geometry();
    this.paint();
  }

  // ---------------------------------------------------------------- where things are

  /** A paragraph's indents and tab stops as they are, or as being dragged. */
  private marks(): { first: number; left: number; right: number; tabs: TabStop[] } {
    const g = this.geo!;
    const p = g.para;
    const left = p.indent ?? 0;
    // (a list's top marker is at its bullet or number, the bottom one at its text)
    const { mark, text } = this.listAt();
    const out = { first: left + (p.list ? mark : p.firstLine ?? 0), left: left + text, right: p.indentRight ?? 0, tabs: [...(p.tabs ?? [])] };
    const d = this.drag;
    if (!d) return out;
    // (where the paragraph's indent goes with the grip there)
    const pt = this.ptAt(d.x, d.free) - (d.grip.kind === 'first' ? mark : d.grip.kind === 'hang' || d.grip.kind === 'left' ? text : 0);
    const width = (g.colRight - g.colLeft) / g.zoom;
    // (a list's first line is its number or bullet, whose text keeps its distance from it: every indent grip moves the item)
    const kind = p.list && (d.grip.kind === 'first' || d.grip.kind === 'hang') ? 'left' : d.grip.kind;
    switch (kind) {
      // (an indent into the margin, from a Word file, can stay there: no further out than it is, never pushed back to 0)
      case 'first': out.first = Math.max(Math.min(0, out.first), Math.min(width - out.right - 9, pt)); break;
      case 'hang': out.left = Math.max(Math.min(0, out.left), Math.min(width - out.right - 9, pt)); break;
      // (the first line moves with it, and is kept short of the right indent too: no further right than the room the farther of the two has)
      // (a list item goes no further out than its level's own place at the margin: past it, Decrease List Level would leave it in the margin)
      case 'left': { const dd = Math.max(Math.min(0, -(p.list ? left : Math.min(out.left, out.first))), Math.min(Math.max(0, width - out.right - 9 - Math.max(out.left, out.first)), pt - left)); out.left += dd; out.first += dd; break; }
      case 'right': out.right = Math.max(Math.min(0, out.right), Math.min(width - Math.max(out.left, out.first) - 9, width - pt)); break;
      case 'tab': if (d.grip.kind !== 'tab') break; if (d.off) out.tabs.splice(d.grip.i, 1); else out.tabs[d.grip.i] = { ...out.tabs[d.grip.i], pos: Math.max(1, Math.min(width, pt)) }; break;
    }
    return out;
  }

  /** How far in from the paragraph's indent a list item's bullet or number and its text are (0 for other text). */
  private listAt(): { mark: number; text: number } {
    const g = this.geo!;
    return (g.para.list && g.list) || { mark: 0, text: 0 };
  }

  /** Points from the left margin at an x across the ruler (from the right one in a right-to-left paragraph, whose indents and tab stops are measured from there). */
  private ptAt(x: number, free: boolean): number {
    const g = this.geo!;
    const pt = (g.para.rtl ? g.colRight - x : x - g.colLeft) / g.zoom;
    return free ? Math.round(pt * 100) / 100 : Math.round((Math.round(pt / scale().snap) * scale().snap) * 1e4) / 1e4;
  }

  private xAt(pt: number): number {
    const g = this.geo!;
    return g.para.rtl ? g.colRight - pt * g.zoom : g.colLeft + pt * g.zoom;
  }

  private gripAt(x: number, y: number): Grip | null {
    if (!this.geo) return null;
    const m = this.marks();
    const near = (pt: number) => Math.abs(this.xAt(pt) - x) <= 5;
    const width = (this.geo.colRight - this.geo.colLeft) / this.geo.zoom;
    if (y <= 9 && near(m.first)) return { kind: 'first' };
    if (y > 9 && y <= 16 && near(m.left)) return { kind: 'hang' };
    if (y > 16 && near(m.left)) return { kind: 'left' };
    if (y > 9 && near(width - m.right)) return { kind: 'right' };
    const i = m.tabs.findIndex((t) => near(t.pos));
    if (i >= 0 && y > 8) return { kind: 'tab', i };
    return null;
  }

  private tipAt(x: number, y: number): string {
    const g = this.gripAt(x, y);
    if (!g) return 'Tab Stop (the button at the left chooses its type)';
    switch (g.kind) {
      case 'first': return 'First Line Indent';
      case 'hang': return 'Hanging Indent';
      case 'left': return `${this.geo?.para.rtl ? 'Right' : 'Left'} Indent (moves the first line with it)`;
      case 'right': return `${this.geo?.para.rtl ? 'Left' : 'Right'} Indent`;
      case 'tab': return `${KIND_NAME[this.marks().tabs[g.i].kind]}: drag to move it, or down off the ruler to remove it`;
    }
  }

  // ---------------------------------------------------------------- dragging

  private down(e: PointerEvent): void {
    // (the main button only, as for every drag: Control-click on a Mac is its right-click)
    if (!dragPress(e)) return;
    this.geo = this.host.geometry();
    if (!this.geo) return;
    e.preventDefault();
    let grip = this.gripAt(e.offsetX, e.offsetY);
    const fresh = !grip;
    if (!grip) {
      // a new tab stop where the ruler was clicked (inside the text's width)
      const pt = this.ptAt(e.offsetX, e.altKey);
      const width = (this.geo.colRight - this.geo.colLeft) / this.geo.zoom;
      if (pt <= 0 || pt > width) return;
      const tabs = [...(this.geo.para.tabs ?? []), { pos: pt, kind: this.tabKind }];
      this.geo = { ...this.geo, para: { ...this.geo.para, tabs } };
      grip = { kind: 'tab', i: tabs.length - 1 };
    }
    this.drag = { grip, x: e.offsetX, x0: e.offsetX, moved: false, off: false, free: e.altKey, fresh };
    this.canvas.setPointerCapture(e.pointerId);
    this.paint();
  }

  private moveTo(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    d.x = e.offsetX;
    d.free = e.altKey;
    if (e.offsetX !== d.x0) d.moved = true;
    d.off = d.grip.kind === 'tab' && e.offsetY > H + 14;
    this.paint();
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    if (!d || !this.geo) return;
    // (an indent grip or a tab stop clicked without moving: left as it is, not snapped to the ruler's steps;
    // a click on the ruler itself still puts a tab stop there, and a tab stop dragged straight down off the ruler is taken away)
    if (!d.moved && !d.off && e.offsetX === d.x0 && !d.fresh) { this.drag = null; this.paint(); return; }
    d.x = e.offsetX;
    const m = this.marks();
    this.drag = null;
    const p = this.geo.para;
    switch (d.grip.kind) {
      case 'first': case 'hang': case 'left': {
        // (a grip that could not move, as a paragraph already past the right indent, is no change and no undo step)
        if (p.list) {
          const indent = Math.round((m.left - this.listAt().text) * 100) / 100;
          if (Math.abs(indent - (p.indent ?? 0)) >= 0.01) this.host.setParas({ indent: indent || undefined }, 'indent');
          break;
        }
        if (m.left === (p.indent ?? 0) && m.first === (p.indent ?? 0) + (p.firstLine ?? 0)) break;
        const firstLine = m.first - m.left;
        this.host.setParas({ indent: m.left || undefined, firstLine: Math.abs(firstLine) < 0.01 ? undefined : firstLine }, 'indent');
        break;
      }
      case 'right': this.host.setParas({ indentRight: m.right || undefined }, 'indent'); break;
      case 'tab': {
        // stops in order, none on top of another
        const tabs = m.tabs.sort((a, b) => a.pos - b.pos).filter((t, i, all) => i === 0 || Math.abs(t.pos - all[i - 1].pos) > 0.5);
        this.host.setParas({ tabs: tabs.length ? tabs : undefined }, 'tabs');
        break;
      }
    }
    this.host.focus();
    this.update();
  }

  // ---------------------------------------------------------------- drawing

  private paint(): void {
    const c = this.canvas;
    const w = this.el.clientWidth, dpr = window.devicePixelRatio || 1;
    if (!w) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(H * dpr); }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(this.el);
    ctx.clearRect(0, 0, w, H);
    const g = this.geo;
    if (!g) return;
    // the paper: grey margins, white where the text goes
    ctx.fillStyle = '#e4e6ea';
    ctx.fillRect(g.pageLeft, 3, g.pageRight - g.pageLeft, H - 6);
    ctx.fillStyle = '#fff';
    ctx.fillRect(g.colLeft, 3, g.colRight - g.colLeft, H - 6);
    ctx.strokeStyle = '#b8bcc4';
    ctx.lineWidth = 1;
    ctx.strokeRect(g.pageLeft + 0.5, 3.5, g.pageRight - g.pageLeft - 1, H - 7);
    // inches from the left margin with eighths, or centimeters with quarters
    ctx.fillStyle = css.getPropertyValue('--muted') || '#5f687b';
    ctx.font = '9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const { major, parts } = scale();
    const step = (major / parts) * g.zoom;
    // (zoomed out, only the numbers there is room for)
    const every1 = [1, 2, 5, 10, 20, 50].find((n) => n * major * g.zoom >= 14) ?? 100;
    // (from the right margin in a right-to-left paragraph)
    const rtl = !!g.para.rtl, zero = rtl ? g.colRight : g.colLeft;
    const from = Math.ceil((g.pageLeft - zero) / step), to = Math.floor((g.pageRight - zero) / step);
    for (let k = from; k <= to; k++) {
      const x = Math.round(zero + k * step) + 0.5;
      // (half a unit has the longest tick, a quarter a shorter one, an eighth the shortest)
      const part = Math.abs(k % parts) / parts;
      if (!part) { if (k && (k / parts) % every1 === 0) ctx.fillText(String(Math.abs(k / parts)), x, 15); }
      else ctx.fillRect(x - 0.5, part === 0.5 ? 9 : (part * 4) % 1 === 0 ? 11 : 12, 1, part === 0.5 ? 6 : (part * 4) % 1 === 0 ? 3 : 1.5);
    }
    const m = this.marks();
    const width = (g.colRight - g.colLeft) / g.zoom;
    // Word's default tab stops, after the last of the paragraph's own
    const last = Math.max(0, ...m.tabs.map((t) => t.pos));
    ctx.fillStyle = '#9aa0aa';
    // (not drawn when closer than 2 pixels apart, and no more than the ruler has room for)
    const every = g.defaultTab && g.defaultTab > 0 ? g.defaultTab : DEFAULT_TAB;
    if (every * g.zoom >= 2) for (let pt = (Math.floor(last / every + 1e-9) + 1) * every, k = 0; pt < width && k < 1000; pt += every, k++) ctx.fillRect(Math.round(this.xAt(pt)), H - 4, 1, 2);
    // the tab stops
    ctx.strokeStyle = '#1d2330';
    ctx.lineWidth = 1.5;
    // (a stop dragged off the ruler is left out of the marks, so it is drawn faint, where it was dragged to, from the stops as they were: not the one after it)
    const off = this.drag?.grip.kind === 'tab' && this.drag.off ? this.drag.grip.i : -1;
    const drawn = off >= 0 ? (g.para.tabs ?? []).map((t, i) => (i === off ? { ...t, pos: Math.max(1, Math.min(width, this.ptAt(this.drag!.x, this.drag!.free))) } : t)) : m.tabs;
    drawn.forEach((t, i) => {
      const x = Math.round(this.xAt(t.pos)) + 0.5;
      const ghost = i === off;
      ctx.globalAlpha = ghost ? 0.3 : 1;
      ctx.beginPath();
      const y = H - 5;
      // (a stop that lines text up at its start has it at the left of the stop in a right-to-left paragraph)
      if (t.kind === (rtl ? 'right' : 'left')) { ctx.moveTo(x, y - 7); ctx.lineTo(x, y); ctx.lineTo(x + 5, y); }
      else if (t.kind === (rtl ? 'left' : 'right')) { ctx.moveTo(x, y - 7); ctx.lineTo(x, y); ctx.lineTo(x - 5, y); }
      else { ctx.moveTo(x, y - 7); ctx.lineTo(x, y); ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); }
      ctx.stroke();
      if (t.kind === 'decimal') ctx.fillRect(x + 2, y - 4, 1.6, 1.6);
      ctx.globalAlpha = 1;
    });
    // the indents: first line (top), hanging (bottom) with the box under it, right
    const tri = (x: number, down: boolean, y: number) => {
      ctx.beginPath();
      if (down) { ctx.moveTo(x - 4.5, y); ctx.lineTo(x + 4.5, y); ctx.lineTo(x, y + 5); }
      else { ctx.moveTo(x - 4.5, y); ctx.lineTo(x + 4.5, y); ctx.lineTo(x, y - 5); }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    ctx.fillStyle = '#f4f5f7';
    ctx.strokeStyle = '#4a5160';
    ctx.lineWidth = 1;
    tri(Math.round(this.xAt(m.first)) + 0.5, true, 2.5);
    const lx = Math.round(this.xAt(m.left)) + 0.5;
    tri(lx, false, 16.5);
    ctx.fillRect(lx - 4.5, 17, 9, 5);
    ctx.strokeRect(lx - 4.5, 17, 9, 5);
    tri(Math.round(this.xAt(width - m.right)) + 0.5, false, 16.5);
    // a line down from what is being dragged
    if (this.drag && !this.drag.off) {
      ctx.strokeStyle = 'rgba(40, 90, 200, 0.6)';
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(this.drag.x + 0.5, 0);
      ctx.lineTo(this.drag.x + 0.5, H);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}
