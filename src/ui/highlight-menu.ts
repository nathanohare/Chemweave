// The menu of the Text Highlight Color button, the same in every mode that has it: Word's highlighter
// colors, No Color, and any other color.

import { WORD_HIGHLIGHTS } from '../io/docx-base';
import { popupHost } from './popup-host';

/** The color the button gives to start with, as in Word. */
export const FIRST_HIGHLIGHT = '#ffff00';
/** The button's picture: ab over a bar of its color. */
export const HIGHLIGHT_LOOK = '<span class="hl-ab" aria-hidden="true">ab</span><span class="hl-bar"></span>';

let close: (() => void) | null = null;

/** Takes the menu away, where it is showing (its document or tab is going). */
export function closeHighlightMenu(): void { close?.(); }

/** Drops the menu down under `anchor` (or takes it away, when it is there already). `now` is the highlighting of the text in hand, `other` the color offered first for any other. */
export function showHighlightMenu(anchor: HTMLElement, colors: { now?: string; other: string }, use: (c: string | undefined) => void): void {
  if (close) { close(); return; }
  const menu = document.createElement('div');
  menu.className = 'hl-menu';
  menu.setAttribute('role', 'menu');
  // (a click in it leaves the text being typed open)
  menu.dataset.keepsTyping = '';
  const outside = (e: Event) => { if (!menu.contains(e.target as Node) && !anchor.contains(e.target as Node)) close?.(); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close?.(); } };
  close = () => {
    close = null;
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', esc, true);
  };
  const pick = (c: string | undefined) => { close?.(); use(c); };
  const grid = document.createElement('div');
  grid.className = 'hl-grid';
  for (const [name, c] of Object.entries(WORD_HIGHLIGHTS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = c;
    b.title = name.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (x) => x.toUpperCase());
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(colors.now === c));
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => pick(c));
    grid.append(b);
  }
  const row = document.createElement('div');
  row.className = 'hl-row';
  const none = document.createElement('button');
  none.type = 'button';
  none.textContent = 'No Color';
  none.title = 'Remove highlighting from the selected text';
  none.addEventListener('mousedown', (e) => e.preventDefault());
  none.addEventListener('click', () => pick(undefined));
  const other = document.createElement('input');
  other.type = 'color';
  other.value = colors.other;
  other.title = 'Any other color (saved to Word as shading, which it shows the same way)';
  other.setAttribute('aria-label', 'Any other color');
  other.addEventListener('change', () => pick(other.value));
  row.append(none, other);
  menu.append(grid, row);
  popupHost().append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(r.left - 60, window.innerWidth - menu.offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 4))}px`;
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc, true);
}
