// Every slide of a running show as a picture to pick (G, the show's menu, a Slide Picker action
// button): over the show in the slide show, and over the presenter's own window in presenter view.

import { slideLabels } from '../deck/behind';
import { firstSlideNumber, type Deck } from '../deck/deck';
import type { Player } from '../deck/playback';
import { paintSlide } from '../deck/slide-view';
import { paintFewAtATime, repaintWhenPictures } from '../render/images';
import { labelledPaint, repaintWhenLabels } from './labelled-paint';

export class ShowGrid {
  private el: HTMLDivElement;
  /** Stops painting the slides again as pictures load and R/S and E/Z labels come. */
  private repaint: (() => void) | null = null;

  /** `pick`: a slide was picked, with its place in a custom show's order (which may play a slide twice). `closed`: the grid is gone. */
  constructor(root: HTMLElement, d: Deck, p: Player, pick: (i: number, pos?: number) => void, private closed: () => void) {
    const grid = (this.el = document.createElement('div'));
    grid.className = 'show-grid';
    grid.setAttribute('role', 'dialog');
    grid.setAttribute('aria-label', 'Slides');
    grid.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === grid) this.close(); });
    const order = p.order ?? d.slides.map((_, i) => i).filter((i) => !d.slides[i].hidden);
    // (each by its slide's number, as the slide list and the slide itself show it: the number to type)
    const first = firstSlideNumber(d.settings);
    const W = 220, H = Math.round((W * d.size.h) / d.size.w);
    const todo: [HTMLCanvasElement, number][] = [];
    for (const [n, i] of order.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'show-grid-slide';
      // (a slide a custom show plays twice is the one showing only at the place it is showing)
      if (p.order ? n === p.position : i === p.i) b.classList.add('now');
      b.setAttribute('aria-label', `Slide ${i + first}`);
      const c = document.createElement('canvas');
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
      const num = document.createElement('span');
      num.textContent = String(i + first);
      b.append(c, num);
      // (at its own place in the show: a slide played twice goes on from the one picked)
      b.addEventListener('click', (e) => { e.stopPropagation(); this.close(); pick(i, p.order ? n : undefined); });
      grid.append(b);
      todo.push([c, i]);
    }
    root.append(grid);
    grid.querySelector<HTMLButtonElement>('.now')?.focus();
    grid.querySelector('.now')?.scrollIntoView?.({ block: 'center' });
    // the pictures a few at a time, so the grid comes up at once
    const open = () => grid.isConnected;
    const paints = todo.map(([c, i]) => labelledPaint(() => slideLabels(d, i), () => { if (d.slides[i]) paintSlide(c, W, H, window.devicePixelRatio || 1, d.page(i), d.docOf(i), '#fff'); }));
    // (pictures still loading draw grey at first: the slides again once they are in, a few at a time too, until the grid is closed)
    const pictures = repaintWhenPictures(open, () => paintFewAtATime(paints, open)), labels = repaintWhenLabels(open, () => paints);
    this.repaint = () => { pictures(); labels(); };
    paintFewAtATime(paints, open);
  }

  /** Take the grid away without a word (the show ends). */
  remove(): void {
    this.repaint?.();
    this.repaint = null;
    this.el.remove();
  }

  close(): void {
    this.remove();
    this.closed();
  }

  /** Keys while the grid is up: arrows move between slides, Enter picks, Esc or G goes back. */
  key(e: KeyboardEvent): void {
    const items = [...this.el.querySelectorAll<HTMLButtonElement>('.show-grid-slide')];
    const at = Math.max(0, items.indexOf(document.activeElement as HTMLButtonElement));
    const cols = Math.max(1, items.filter((b) => b.offsetTop === items[0].offsetTop).length);
    const k = e.key;
    const to = (i: number) => items[Math.max(0, Math.min(items.length - 1, i))]?.focus();
    if (k === 'Escape' || k === 'g' || k === 'G') this.close();
    else if (k === 'Enter' || k === ' ') items[at]?.click();
    else if (k === 'ArrowRight') to(at + 1);
    else if (k === 'ArrowLeft') to(at - 1);
    // (up or down a row, to the slide below or above, the last of a shorter row; nothing past the first or last row, as in the Slide Sorter)
    else if (k === 'ArrowDown') { if (Math.floor(at / cols) < Math.floor((items.length - 1) / cols)) to(at + cols); }
    else if (k === 'ArrowUp') { if (at >= cols) to(at - cols); }
    else if (k === 'Home') to(0);
    else if (k === 'End') to(items.length - 1);
  }
}
