// Moving a window that floats beside the work (the User Guide, What's New) by its title bar.

import { dragPress } from './drag-press';
import { placeAboveFoot } from './float-box';

/** Drag `el` by `head`, keeping `least` pixels of its height above the status bar. */
export function dragByHead(head: HTMLElement, el: HTMLElement, least: number): void {
  head.addEventListener('pointerdown', (e) => {
    // (the main button only: a right-click, or Control-click on a Mac, doesn't carry the window along)
    if (!dragPress(e) || (e.target as HTMLElement).closest('button, input')) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      el.style.left = `${Math.max(0, Math.min(innerWidth - 80, m.clientX - dx))}px`;
      placeAboveFoot(el, m.clientY - dy, least);
      el.style.right = 'auto';
    };
    // (a drag the browser takes over, as a touch gesture, ends in pointercancel and not pointerup)
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  });
}
