// Text put into a CSS selector or into HTML, escaped rather than cut: a selector built from a name
// that comes from outside the page's own markup (a settings file, a hand-edited ribbon layout) never
// breaks or matches something else for a quote or a backslash in it, and text written into HTML
// keeps its "&" and "<" (Find & Replace).

/** Text escaped for a CSS selector (as an identifier, or inside a quoted attribute value): CSS.escape
 *  where the browser has it, else by hand (each character but letters, digits, _ and - escaped). */
export function cssEscape(s: string): string {
  const css = (globalThis as { CSS?: { escape?: (s: string) => string } }).CSS;
  if (typeof css?.escape === 'function') return css.escape(s);
  return s.replace(/[^\w-]/g, (c) => (c < ' ' || c === '\x7f' ? `\\${c.charCodeAt(0).toString(16)} ` : `\\${c}`));
}

/** The selector for the buttons and menu items that run a command: [data-cmd="…"], escaped. */
export const cmdSel = (cmd: string): string => `[data-cmd="${cssEscape(cmd)}"]`;

/** Text written into HTML as it reads: "&", "<" and ">" escaped, never left out. */
export const htmlText = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Tick or untick (aria-checked) the menu items under `root` that run each command of `ticks`, with
 * each command's selector escaped (cmdSel). `only` picks which of its elements are such items:
 * a button that runs a command of the same name takes no aria-checked.
 */
export function tickMenuItems(root: ParentNode, ticks: Record<string, boolean>, only = '[role^="menuitem"]'): void {
  for (const [cmd, on] of Object.entries(ticks)) for (const m of root.querySelectorAll(`${cmdSel(cmd)}${only}`)) m.setAttribute('aria-checked', String(on));
}
