// The Ink toolbox (Draw > Ink Toolbox, View > Toolboxes > Ink): the Draw tab's tools and options in a
// bar that floats over the page in every mode, within reach of the pen. It docks as other toolboxes do.

import { inkOptions, type InkOptionsHost } from './draw-tab';

/** Its tools, in the order of the Draw tab's. */
export const INK_TOOLBOX_CMDS = ['draw-select', 'draw-lasso', 'ink-eraser', 'ink-pen', 'ink-highlighter'] as const;

/** Fills the toolbox's body; the function returned shows the options as they are now. */
export function buildInkToolbox(body: HTMLElement, vertical: boolean, h: { button(cmd: string): HTMLElement; ink: InkOptionsHost }): () => void {
  body.classList.add('ink-box');
  body.classList.toggle('ink-vertical', vertical);
  const tools = document.createElement('div');
  tools.className = 'ink-tools';
  tools.append(...INK_TOOLBOX_CMDS.map((c) => h.button(c)));
  const row = document.createElement('div');
  body.append(tools, row);
  // (the keyboard stays with the text or the cell worked in: a list takes it to open)
  body.addEventListener('mousedown', (e) => { if (!(e.target as Element).closest('select, label, input')) e.preventDefault(); });
  return inkOptions(row, h.ink);
}
