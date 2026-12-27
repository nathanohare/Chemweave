// The drawing tools of a small drawing window (the Knowledge Base's Draw window, the R-Group Table's Draw
// Group): the program's own tools working in the window's box, picked from one row of buttons.

import { ICONS } from '../icons';

/** What the row of buttons needs of the program's drawing tools. */
export interface DrawToolsHost {
  /** Pick a drawing tool by name (bond-single, ring-benzene, eraser…), or an element by its atomic number. */
  tool(t: string | number): void;
  /** The tool in use (the element tool as its element's atomic number), to light its button. */
  current(): string | number;
}

/** Bonds, rings, a chain and the eraser, then common elements. */
const DRAW_TOOLS: [string, string][] = [
  ['bond-single', 'Single bond'], ['bond-double', 'Double bond'], ['bond-triple', 'Triple bond'], ['bond-wedge', 'Wedged bond'], ['bond-hashWedge', 'Hashed wedged bond'],
  ['ring-benzene', 'Benzene ring'], ['ring-6', 'Cyclohexane ring'], ['ring-5', 'Cyclopentane ring'], ['chain', 'Chain'], ['eraser', 'Eraser'],
];
const DRAW_ATOMS: [string, number][] = [['C', 6], ['H', 1], ['N', 7], ['O', 8], ['S', 16], ['P', 15], ['F', 9], ['Cl', 17], ['Br', 35], ['I', 53]];

/** The row of tools; the one in use stays lit (a hotkey changes it too) until `stop`. */
export function drawToolsRow(host: DrawToolsHost): { el: HTMLElement; stop: () => void } {
  const el = document.createElement('div');
  el.className = 'kb-draw-tools';
  el.setAttribute('role', 'toolbar');
  el.setAttribute('aria-label', 'Drawing tools');
  const lit: { b: HTMLButtonElement; t: string | number }[] = [];
  const light = () => { const now = host.current(); for (const { b, t } of lit) b.classList.toggle('on', t === now); };
  const tool = (t: string | number, title: string, icon: string | null, text: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = title;
    if (typeof t === 'number') b.className = 'kb-draw-atom';
    if (icon) b.innerHTML = icon; else b.textContent = text;
    b.addEventListener('click', () => { host.tool(t); light(); });
    lit.push({ b, t });
    return b;
  };
  for (const [name, title] of DRAW_TOOLS) el.append(tool(name, title, ICONS[name] ?? null, title));
  const sep = document.createElement('span');
  sep.className = 'kb-draw-sep';
  el.append(sep);
  for (const [sym, z] of DRAW_ATOMS) el.append(tool(z, `${sym}: click an atom to make it ${sym}, or empty space to add one`, null, sym));
  light();
  const timer = window.setInterval(light, 250);
  return { el, stop: () => clearInterval(timer) };
}
