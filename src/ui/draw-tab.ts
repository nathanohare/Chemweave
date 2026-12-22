// The Draw tab's Ink group, the same in every mode: the color, thickness and transparency of the
// pen in use (the Pen and the Highlighter each keep their own), and of the ink selected.

import { inkOn } from '../design/diagrams';
import { HIGHLIGHT_COLORS, INK_WIDTHS, PEN_COLORS, CONVERT_TIP, SNAP_TIP, type InkLook, type InkPen } from '../design/ink';
import { ICONS } from '../icons';

export interface InkOptionsHost {
  /** The pen the options are for now (the one picked, the one the selected ink was drawn with, or the last used), and how it draws. */
  now(): { pen: InkPen; look: InkLook };
  set(pen: InkPen, patch: Partial<InkLook>): void;
  /** Snap to Text: whether the Highlighter colors the text, cells, atoms and bonds it is drawn over, instead of drawing a line. */
  snap(): boolean;
  setSnap(on: boolean): void;
  /** Whether ink is selected that Convert Ink with AI can read, with a model linked. */
  canConvert(): boolean;
  convert(): void;
}

const NAMES: Record<string, string> = {
  '#e53935': 'Red', '#1e5bd8': 'Blue', '#2e8b57': 'Green', '#111111': 'Black', '#ffffff': 'White',
  '#ffeb3b': 'Yellow', '#7cf27c': 'Bright Green', '#5ee0ff': 'Turquoise', '#ff8ad8': 'Pink',
};
const CLEAR = [0, 0.25, 0.5, 0.75];

/** Fills `row` with the options; the function returned shows them as they are now. */
export function inkOptions(row: HTMLElement, host: InkOptionsHost): () => void {
  row.classList.add('ink-options');
  const swatches = document.createElement('div');
  swatches.className = 'ink-swatches';
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', 'Ink Color');
  const more = document.createElement('input');
  more.type = 'color';
  more.className = 'ink-more';
  more.title = 'More Colors…';
  more.setAttribute('aria-label', 'More Colors…');
  more.addEventListener('change', () => host.set(host.now().pen, { color: more.value.toLowerCase() }));
  const field = (label: string, name: string) => {
    const l = document.createElement('label');
    l.className = 'ink-field';
    const s = document.createElement('select');
    s.dataset.ink = name;
    l.append(label, s);
    return { l, s };
  };
  const width = field('Thickness', 'width'), clear = field('Transparency', 'transparency');
  width.s.addEventListener('change', () => host.set(host.now().pen, { width: Number(width.s.value) }));
  clear.s.addEventListener('change', () => host.set(host.now().pen, { transparency: Number(clear.s.value) }));
  const snap = document.createElement('button');
  snap.type = 'button';
  snap.className = 'ink-snap';
  snap.innerHTML = '<span class="hl-ab" aria-hidden="true">ab</span>';
  snap.title = SNAP_TIP;
  snap.setAttribute('aria-label', 'Snap to Text');
  snap.addEventListener('click', () => host.setSnap(!host.snap()));
  const convert = document.createElement('button');
  convert.type = 'button';
  convert.className = 'ink-convert';
  convert.innerHTML = `${ICONS['ink-convert']}<span>Convert with AI…</span>`;
  convert.title = CONVERT_TIP;
  convert.addEventListener('click', () => host.convert());
  row.append(swatches, width.l, clear.l, convert);

  let shown = '';
  const show = () => {
    convert.hidden = !host.canConvert();
    const { pen, look } = host.now();
    const on = host.snap(), key = JSON.stringify([pen, look, on]);
    if (key === shown) return;
    shown = key;
    const presets = pen === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS;
    // (the swatch or button pressed keeps the keyboard's focus when the row is drawn again)
    const had = swatches.contains(document.activeElement) ? document.activeElement as HTMLElement : null, focus = had?.dataset.color;
    swatches.replaceChildren(...presets.map((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ink-swatch';
      b.dataset.color = c;
      b.style.background = c;
      b.title = NAMES[c] ?? c;
      b.setAttribute('aria-label', NAMES[c] ?? c);
      b.setAttribute('aria-pressed', String(c === look.color));
      b.addEventListener('click', () => host.set(pen, { color: c }));
      return b;
    }), more, ...(pen === 'highlighter' ? [snap] : []));
    snap.setAttribute('aria-pressed', String(on));
    snap.style.setProperty('--hl', look.color);
    snap.style.setProperty('--hl-text', inkOn(look.color));
    (focus ? swatches.querySelector<HTMLElement>(`[data-color="${focus}"]`) : had)?.focus();
    more.value = look.color;
    more.classList.toggle('on', !presets.includes(look.color));
    fill(width.s, INK_WIDTHS[pen], look.width, (v) => `${v} pt`);
    fill(clear.s, CLEAR, look.transparency, (v) => `${Math.round(v * 100)}%`);
  };
  show();
  return show;
}

/** A list of the usual values, with the one in use added where it is another. */
function fill(s: HTMLSelectElement, usual: number[], value: number, name: (v: number) => string): void {
  const all = usual.includes(value) ? usual : [...usual, value].sort((a, b) => a - b);
  s.replaceChildren(...all.map((v) => new Option(name(v), String(v), false, v === value)));
}
