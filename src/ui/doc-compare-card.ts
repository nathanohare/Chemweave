// Compare with Original (Make Editable, Document mode): a card beside a structure made from a
// picture, with the picture and the structure side by side at the same size, how the picture was
// read, and Revert to Picture, Edit Structure and Keep. It follows the structure as the page
// scrolls, and goes when another thing is picked.

import type { Contents } from '../model';
import type { DocStyle } from '../style';
import type { FromPicture } from '../document/document';
import { figures } from '../document/doc-file';
import { infoIcon } from './info-tip';
import { windowFoot } from './float-box';
import { showableSrc } from '../render/images';

export interface CompareCardHost {
  /** Where the structure is on screen (client pixels); null when it isn't shown. */
  where(): DOMRect | null;
  revert(): void;
  edit(): void;
  /** Convert to Figure: draw it by hand instead (offered when it was read doubtfully). */
  convert?(): void;
  /** The card closed (Keep, Escape, or closed from outside). */
  closed(): void;
}

/** Largest size of each side of the card, in CSS pixels. */
const PANE_W = 230, PANE_H = 150;

/** How the picture was read, said briefly: who read it and how sure it was. */
export function readSummary(fp: FromPicture, problems: string[]): string {
  const parts = fp.parts ?? [];
  const sure = parts.flatMap((p) => ('graph' in p ? [p.graph.confidence] : []));
  const how = parts.some((p) => 'molblock' in p) ? 'Read by the AI model' : 'Read on this computer';
  const pct = sure.length ? ` · ${Math.round(Math.min(...sure) * 100)}% sure` : '';
  return `${how}${pct}${problems.length ? ': check it' : ''}`;
}

export class CompareCard {
  readonly el: HTMLElement;
  private raf = 0;

  constructor(readonly id: number, contents: Contents, fp: FromPicture, style: DocStyle, problems: string[], private host: CompareCardHost) {
    const el = (this.el = document.createElement('div'));
    el.className = 'compare-card';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Compare with Original');
    const head = document.createElement('div');
    head.className = 'cc-head';
    const title = document.createElement('b');
    title.textContent = 'Compare with Original';
    const status = document.createElement('span');
    status.className = 'cc-status';
    status.textContent = readSummary(fp, problems);
    const about = 'The picture and the structure made from it, side by side at the same size. Look for atoms, bonds or labels that differ. '
      + 'Keep closes this; Compare with Original opens it again.'
      + (problems.length ? ` Why to check it: ${problems.join(' ')}` : '');
    head.append(title, infoIcon(about), status);
    const panes = comparePanes(contents, fp, style);
    const buttons = document.createElement('div');
    buttons.className = 'cc-buttons';
    const button = (label: string, title: string, go: () => void, primary = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      if (primary) b.className = 'primary';
      b.addEventListener('click', go);
      return b;
    };
    // read doubtfully: drawing it by hand over the picture is offered first
    const doubt = problems.length > 0 && !!this.host.convert;
    buttons.append(
      button('Revert to Picture', 'Restore the original picture', () => { this.close(); this.host.revert(); }),
      ...(doubt ? [button('Convert to Figure…', 'Draw it yourself instead: an empty figure the picture\'s size in its place, with the picture beside it to copy or trace', () => { this.close(); this.host.convert?.(); }, true)] : []),
      button('Edit Structure', 'Open the structure in the drawing tools to fix it', () => { this.close(); this.host.edit(); }),
      button('Keep', 'Keep the structure and close this', () => this.close(), !doubt),
    );
    el.append(head, panes, buttons);
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); this.close(); } });
    document.body.append(el);
    this.follow();
  }

  /** Beside the structure (right, else left, else under it), kept on screen; hidden while the structure isn't shown. */
  private follow = (): void => {
    if (!this.el.isConnected) return;
    const r = this.host.where();
    if (!r) this.el.style.visibility = 'hidden';
    else {
      this.el.style.visibility = '';
      const cw = this.el.offsetWidth, ch = this.el.offsetHeight, gap = 12, m = 8;
      const W = window.innerWidth, H = windowFoot();
      let left: number, top: number;
      if (r.right + gap + cw <= W - m) { left = r.right + gap; top = r.top; }
      else if (r.left - gap - cw >= m) { left = r.left - gap - cw; top = r.top; }
      else { left = r.left; top = r.bottom + gap; }
      left = Math.max(m, Math.min(left, W - cw - m));
      top = Math.max(m, Math.min(top, H - ch - m));
      this.el.style.left = `${Math.round(left)}px`;
      this.el.style.top = `${Math.round(top)}px`;
    }
    this.raf = requestAnimationFrame(this.follow);
  };

  close(): void {
    if (!this.el.isConnected) return;
    cancelAnimationFrame(this.raf);
    this.el.remove();
    this.host.closed();
  }
}

/**
 * The width and height of the box a w × h picture fills on the page, turned `rot` degrees
 * (Arrange > Rotate) about its middle.
 */
export function turnedSize(w: number, h: number, rot = 0): { w: number; h: number } {
  const t = (rot * Math.PI) / 180;
  const c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  return { w: w * c + h * s, h: w * s + h * c };
}

/**
 * The box the picture fills on the page (in the structure's points): its own (fp.at) turned as the
 * page turns it, about its middle. Make Editable turns the structure the same way (turnedLike), so
 * the two sides show what is on the page.
 */
function shownBox(fp: FromPicture): { x: number; y: number; w: number; h: number } {
  const { w, h } = turnedSize(fp.at.w, fp.at.h, fp.picture.rot);
  return { x: fp.at.x + (fp.at.w - w) / 2, y: fp.at.y + (fp.at.h - h) / 2, w, h };
}

/**
 * Paint a picture as the page shows it, in the middle of a canvas: its cropping taken off, `w` × `h`
 * canvas pixels before it is turned, flipped and turned as the page draws it (flipped first,
 * then turned clockwise about its middle).
 */
export function paintShown(g: CanvasRenderingContext2D, img: HTMLImageElement, pic: FromPicture['picture'], cw: number, ch: number, w: number, h: number): void {
  const cr = pic.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const iw = img.naturalWidth, ih = img.naturalHeight;
  g.save();
  g.translate(cw / 2, ch / 2);
  g.rotate(((pic.rot ?? 0) * Math.PI) / 180);
  g.scale(pic.flipH ? -1 : 1, pic.flipV ? -1 : 1);
  g.drawImage(img, cr.l * iw, cr.t * ih, Math.max(1e-3, (1 - cr.l - cr.r) * iw), Math.max(1e-3, (1 - cr.t - cr.b) * ih), -w / 2, -h / 2, w, h);
  g.restore();
}

/** The picture and the structure made from it side by side, at one scale (the picture's area on the page in the structure's points, fitted to a side). */
export function comparePanes(contents: Contents, fp: FromPicture, style: DocStyle): HTMLElement {
  const box = shownBox(fp);
  const s = Math.min(PANE_W / box.w, PANE_H / box.h, 3);
  const w = Math.max(1, Math.round(box.w * s)), h = Math.max(1, Math.round(box.h * s));
  const panes = document.createElement('div');
  panes.className = 'cc-panes';
  panes.append(pane('Original picture', w, h, (c) => drawPicture(c, fp, s)), pane('Editable structure', w, h, (c) => drawStructure(c, contents, style, box, s)));
  return panes;
}

function pane(caption: string, w: number, h: number, draw: (c: HTMLCanvasElement) => void): HTMLElement {
  const fig = document.createElement('figure');
  const c = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  draw(c);
  const cap = document.createElement('figcaption');
  cap.textContent = caption;
  fig.append(c, cap);
  return fig;
}

/** The picture as it is shown on the page (paintShown), at `s` CSS pixels to its point. */
function drawPicture(c: HTMLCanvasElement, fp: FromPicture, s: number): void {
  const img = new Image();
  img.onload = () => {
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    const k = (s * c.width) / Math.max(1, parseFloat(c.style.width));
    paintShown(g, img, fp.picture, c.width, c.height, fp.at.w * k, fp.at.h * k);
  };
  const src = showableSrc(fp.picture.src);
  if (src) img.src = src;
}

/** The structure where the picture lies on the page (`shown`), at `s` CSS pixels to its point. */
function drawStructure(c: HTMLCanvasElement, contents: Contents, style: DocStyle, shown: { x: number; y: number }, s: number): void {
  const g = c.getContext('2d');
  if (!g) return;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  const k = (s * c.width) / Math.max(1, parseFloat(c.style.width));
  const box = figures.record(contents, style).pic?.box;
  const bmp = box && figures.bitmap(contents, style, k, true);
  if (!box || !bmp) return;
  g.drawImage(bmp, (box.x1 - shown.x) * k, (box.y1 - shown.y) * k, (box.x2 - box.x1) * k, (box.y2 - box.y1) * k);
}
