// The R-Group Table's Draw Group: a small canvas with an attachment point (a wavy line on the end of a
// bond) to draw an R group out from, with the program's own drawing tools and keys. The drawing area is
// placed over the window's box, so it can't be a modal window, which would cover it: it dims the page itself.

import type { Contents } from '../model';
import { drawnGroupProblem, groupOnly, type DrawnGroup } from '../chem/rgroup-draw';
import { drawToolsRow, type DrawToolsHost } from './draw-tools';
import { infoIcon } from './info-tip';

/** The program's drawing tools, working in the window's box. */
export interface GroupDrawing extends DrawToolsHost {
  /** Draw `contents` in the box `area` gives the place of on screen; `done` hears the drawing when it ends (null: canceled). */
  start(contents: Contents, area: () => DOMRect | null, done: (c: Contents | null) => void): void;
  /** End the drawing: true keeps it, false cancels. */
  finish(keep: boolean): void;
  /** A drawing to start from: an attachment point, its bond ending in `label` when one was typed. */
  blank(label?: string): Contents;
  /** Start the drawing again from an attachment point, as one step to undo. */
  clear(): void;
  /** Esc, as pressed on the drawing: ends what a tool is doing, then cancels, asking first when something was drawn. */
  escape(): void;
  flash(text: string, ms?: number): void;
}

const INFO = 'Draw the group outward from the attachment point (the wavy line), using these buttons, the toolbox and the usual keys: point at an atom and type N, O, Cl…, or draw bonds from it. The end of the starting bond is a CH₃ until you change it.';
const TEXT_INFO = 'The table shows the drawing unless you type a label here (4-MeOC₆H₄). The formula and masses are always calculated from the drawing.';

/** Draw (or draw again) what `label` (R1) is; null when it is canceled. */
export function drawGroup(label: string, start: { group?: DrawnGroup; typed?: string }, dr: GroupDrawing): Promise<DrawnGroup | null> {
  return new Promise((resolve) => {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    const button = (text: string, title: string, run: () => void) => { const b = make('button', '', text); b.type = 'button'; b.title = title; b.addEventListener('click', run); return b; };
    const d = make('dialog', 'group-draw');
    const name = `Draw ${label}`;
    d.setAttribute('aria-label', name);
    const win = make('div', 'kb-draw');
    const head = make('div', 'kb-draw-head');
    const title = make('h3', 'kb-draw-title has-info', name);
    title.append(infoIcon(INFO));
    head.append(title, button('✕', 'Cancel (Esc)', () => dr.finish(false)));
    const tools = drawToolsRow(dr);
    const box = make('div', 'kb-draw-box');
    const foot = make('div', 'kb-draw-foot');
    const field = make('label', 'group-draw-text');
    const words = make('span', '', 'Label in Table');
    words.append(infoIcon(TEXT_INFO));
    const text = make('input', '');
    text.type = 'text';
    text.spellcheck = false;
    text.placeholder = 'Show the drawing';
    text.setAttribute('aria-label', 'Label in Table');
    text.value = start.group?.text ?? '';
    field.append(words, text);
    const ok = button('Apply', 'Use this group (Ctrl+Enter)', () => dr.finish(true));
    ok.className = 'primary';
    foot.append(button('Clear', 'Start again from the attachment point', () => dr.clear()), field, make('span', 'kb-draw-gap'), button('Cancel', 'Leave the group as it was (Esc)', () => dr.finish(false)), ok);
    win.append(head, tools.el, box, foot);
    d.append(win);
    // (keys pressed in the window, not on the drawing, which has its own)
    d.addEventListener('keydown', (e) => {
      const apply = e.key === 'Enter' && (e.target === text || e.ctrlKey || e.metaKey);
      if (e.isComposing || (!apply && e.key !== 'Escape')) return;
      e.preventDefault();
      e.stopPropagation();
      if (apply) dr.finish(true); else dr.escape();
    });
    const begin = (c: Contents) => dr.start(c, () => (box.isConnected ? box.getBoundingClientRect() : null), ended);
    const ended = (got: Contents | null) => {
      const wrong = got && drawnGroupProblem(got);
      if (got && wrong) { dr.flash(wrong, 6000); begin(got); return; }
      tools.stop();
      d.close();
      d.remove();
      const label = text.value.trim();
      resolve(got && { drawing: groupOnly(got), ...(label ? { text: label } : {}) });
    };
    document.body.append(d);
    d.show();
    begin(start.group?.drawing ?? dr.blank(start.typed));
  });
}
