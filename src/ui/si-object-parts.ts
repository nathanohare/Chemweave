// Parts a Custom section's figure and table editors share (si-figure.ts, si-table.ts): the
// Caption box next to the Label box, and the heading's Go To Text pill, which shows where the
// figure or table is in the section's text (as a spectra page's Go To Data Page does).

import type { SiRichBox } from './si-rich';

/** The Caption box with its name, to go next to the Label box. */
export function captionPart(box: SiRichBox, kind: 'figure' | 'table'): HTMLElement {
  const part = document.createElement('div');
  part.className = 'si-part si-caption-part';
  part.title = `The ${kind}’s caption, printed after its label (Bold, Italic, sub- and superscripts and @ mentions as in the text)`;
  part.append('Caption', box.el);
  return part;
}

/** The heading's Go To Text pill. */
export function goToTextButton(kind: 'figure' | 'table', go: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'si-chip si-chip-btn si-go-text';
  b.textContent = 'Go To Text';
  b.title = `Show where this ${kind} is in the section’s text`;
  b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
  return b;
}
