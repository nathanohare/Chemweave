// The buttons that run a command, copies included. A command can have a button on a ribbon, a
// toolbox or a menu (data-cmd), and copies of it in groups of your own (Customize the Ribbon),
// which carry data-own-cmd instead, so that nothing grays or runs them twice. Anything that looks
// for a command's button goes through here, so a copy is never missed: where its drop-down opens,
// its tip, its ▾, its right-click menu, what pointing at it previews.

import { cmdSel, cssEscape } from './escape';

/** The kinds of command name a button carries: a menu command's (data-cmd), a Spreadsheet one's (data-sh) or a Document one's (data-doc). */
export type ButtonKind = 'cmd' | 'sh' | 'doc';

/** Any button that runs a menu command, copies included. */
export const COMMAND_BUTTONS = '[data-cmd], [data-own-cmd]';

/** The selector for the buttons that run `cmd`, copies included; `within`: only those inside it (".ribbon"). */
export function buttonsFor(cmd: string, within = '', kind: ButtonKind = 'cmd'): string {
  const at = within ? `${within} ` : '';
  // (a Spreadsheet or Document button's copy keeps the button's own data-sh or data-doc)
  return kind === 'cmd' ? `${at}${cmdSel(cmd)}, ${at}[data-own-cmd="${cssEscape(cmd)}"]` : `${at}[data-${kind}="${cssEscape(cmd)}"]`;
}

/** The menu command a button runs, whether it is the command's own button or a copy. */
export const commandOf = (b: HTMLElement): string | undefined => b.dataset.cmd ?? b.dataset.ownCmd;

/** The button for a menu command that `at` is in, copies included, and its command; null outside one. `within`: only one matching it. */
export function commandAt(at: EventTarget | null, within?: string): { button: HTMLElement; cmd: string } | null {
  const button = at instanceof Element ? at.closest<HTMLElement>(COMMAND_BUTTONS) : null;
  const cmd = button && commandOf(button);
  return button && cmd && (!within || button.matches(within)) ? { button, cmd } : null;
}

let last: Element | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => { last = e.target instanceof Element ? e.target.closest(`${COMMAND_BUTTONS}, [data-doc], [data-sh]`) : null; }, true);
}

// (not an item of a menu: the menu closes as the item runs)
const shows = (x: Element | null): x is HTMLElement => x instanceof HTMLElement && x.isConnected && !!x.offsetParent && !x.closest('.menu');

/**
 * The button a command was run from, or one for it that is showing: the button pressed last when
 * it runs the command (a copy in a group of your own included), else the first one showing. Null
 * when none is showing. `also`: other buttons that count (the flyout button its list closed under).
 */
export function buttonFor(cmd: string, o: { kind?: ButtonKind; also?: string; pressed?: Element | null } = {}): HTMLElement | null {
  const sel = `${buttonsFor(cmd, '', o.kind)}${o.also ? `, ${o.also}` : ''}`;
  const pressed = o.pressed === undefined ? last : o.pressed;
  if (shows(pressed) && pressed.matches(sel)) return pressed;
  return [...document.querySelectorAll<HTMLElement>(sel)].find(shows) ?? null;
}

/** Where a command's drop-down opens: `gap` under its button (buttonFor), or at `else` when no button for it is showing. */
export function under(cmd: string, or: { left: number; bottom: number } = { left: 200, bottom: 120 }, o: { kind?: ButtonKind; gap?: number } = {}): { left: number; bottom: number } {
  const r = buttonFor(cmd, o)?.getBoundingClientRect();
  return r ? { left: r.left, bottom: r.bottom + (o.gap ?? 0) } : or;
}

/** The tip of a command's ribbon buttons, copies included (also kept as data-tip, which the shortcut is added to). */
export function setCommandTip(cmd: string, tip: string): void {
  for (const b of document.querySelectorAll<HTMLElement>(buttonsFor(cmd, '.ribbon'))) b.dataset.tip = b.title = tip;
}

/**
 * Pressing the ▾ on a button matching `within` opens the command's options (`open`, with the
 * button's place) and doesn't run the command, unless `open` says it has none (false). Listened for before the button hears the click, as
 * a copy runs its command from a listener on itself.
 */
export function onDropArrow(within: string, open: (cmd: string, r: DOMRect) => boolean): void {
  document.addEventListener('click', (e) => {
    const at = e.target instanceof Element && e.target.closest('.cr-drop') ? commandAt(e.target, within) : null;
    if (!at || !open(at.cmd, at.button.getBoundingClientRect())) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}

/** The menu items and ribbon buttons whose right-click menu puts them on the Quick Access Toolbar. */
export const QUICK_ACCESS_FROM = 'header .menu [data-cmd], #backstage .menu [data-cmd], .ribbon button[data-cmd], .ribbon button[data-own-cmd]';
