// The file's own keys (Save, Save As, Open, New, Print, Close, the next and previous tab) work
// from any text box, as in Office: the speaker notes, Outline View, a Smart Scheme row, a comment,
// the Find box, text typed on the drawing. Not in a window (the keys wait until it is closed), and
// not in a document's text or a sheet's cells, whose own keys already send them (Excel ignores
// Ctrl+S while a cell is being typed in).

import { chordOf } from './keymap';

/** The commands the file keys run from a text box. */
export const FIELD_FILE_KEYS: ReadonlySet<string> = new Set(['save', 'save-as', 'open', 'new', 'new-slides', 'new-document', 'new-sheet', 'print', 'close-tab', 'next-tab', 'prev-tab', 'autosave']);

/** Places whose text boxes keep the file keys to themselves (or send them on their own). */
const NOT_FROM = 'dialog, .menu, .menu-wrap, #backstage, #sheet-pane, .doc-input';

/** Is this a box being typed in (not a check box, button or slider)? */
export function isTypingField(t: EventTarget | null): t is HTMLElement {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  // (isContentEditable, or the attribute where the page can't work it out)
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.getAttribute?.('contenteditable') === 'true') return true;
  return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes((el as HTMLInputElement).type);
}

/**
 * Does the box a key was pressed in use it itself? One being typed in, a list, a number or a slider
 * keeps every key. A check box or radio button left with the focus after a click keeps only those that
 * work it (Space, Enter, Tab, and a radio button's arrows), so Delete, Undo, the arrows and the tool keys go to
 * the drawing.
 */
export function boxKeepsKey(t: EventTarget | null, e: Pick<KeyboardEvent, 'key' | 'code'>): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.tagName === 'SELECT' || isTypingField(t)) return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  if (type !== 'checkbox' && type !== 'radio') return true;
  return e.code === 'Space' || e.key === ' ' || e.key === 'Enter' || e.key === 'Tab' || (type === 'radio' && e.key.startsWith('Arrow'));
}

/**
 * The file command a key pressed in a text box runs (`lookup` gives the action set for a chord
 * among the app's commands, such as "command save"), or null when the box keeps the key.
 */
export function fieldFileCommand(target: EventTarget | null, chord: string | null, lookup: (chord: string) => string | undefined | null): string | null {
  if (!chord || !/^(Ctrl|Meta|Cmd)\+/.test(chord) || !isTypingField(target) || target.closest(NOT_FROM)) return null;
  const act = lookup(chord);
  const name = act?.startsWith('command ') ? act.slice(8) : null;
  return name && FIELD_FILE_KEYS.has(name) ? name : null;
}

/** The key maps of the files that have one of their own, before the keys for anywhere. */
export type FieldKeyMode = 'slides' | 'sheet' | 'document';

/** The action a chord runs in the File view or a text box: a file command from the showing file's own keys, else the one for anywhere. */
export function fileKeyAction(chord: string, mode: FieldKeyMode | null, lookup: (ctx: FieldKeyMode | 'command', chord: string) => string | undefined | null): string | null {
  const own = mode ? lookup(mode, chord) : null;
  if (own?.startsWith('command ') && FIELD_FILE_KEYS.has(own.slice(8))) return own;
  return lookup('command', chord) ?? null;
}

/** Text boxes left alone when a tab is left: a window's, the File page's, and a document's text, which its own mode puts away. */
const NOT_LEFT = 'dialog, #backstage, .doc-input';

/**
 * Leave the text box being typed in (a ribbon or panel box, a comment, a sheet's text box), so it
 * puts what was typed where it was typed. Called while the tab being left still shows: a box left
 * to lose the focus by itself does so once the next tab is showing, and its "change" went into that one.
 */
export function leaveTypedBox(root: Document = document): void {
  const at = root.activeElement;
  if (isTypingField(at) && !at.closest(NOT_LEFT)) at.blur();
}

/** What the Undo and Redo keys' handler needs from the app. */
export interface HistoryKeyHooks {
  /** Is something in front whose own keys don't undo (an SI project, Slide Sorter, a Notes Page view), and the key for it, not for a window over it? */
  active(e: KeyboardEvent): boolean;
  lookup(chord: string, e: KeyboardEvent): string | undefined | null;
  undo(): void;
  redo(): void;
}

/**
 * The window's handler for the keys set for Undo and Redo where the drawing that answers them
 * elsewhere is covered. A text box keeps its own undo while typing, and a window its keys.
 */
export function historyKeyHandler(h: HistoryKeyHooks): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.defaultPrevented || !h.active(e) || isTypingField(e.target) || (e.target as HTMLElement | null)?.closest?.('dialog, .menu, #backstage')) return;
    const chord = chordOf(e), act = chord ? h.lookup(chord, e) : null;
    if (act !== 'command undo' && act !== 'command redo') return;
    e.preventDefault();
    if (act === 'command undo') h.undo(); else h.redo();
  };
}

/** What the file keys' handler needs from the app. */
export interface FieldKeyHooks {
  /** The action set for a chord in one of the app's key maps ("command save"), if any. */
  lookup(ctx: FieldKeyMode | 'command', chord: string, e: KeyboardEvent): string | undefined | null;
  /** The showing file's own key map, asked first (Ctrl+N is New Presentation, Document or Spreadsheet there), or null on a canvas. */
  mode(): FieldKeyMode | null;
  /** Finish what is being typed in boxes that keep it until then (the speaker notes). */
  flush(): void;
  run(name: string): void;
}

/**
 * The window's handler (capture phase) for the file keys pressed in a text box: what is typed
 * goes in first (the box is sent "change", as a box that takes its text when changed or left
 * does: Outline View, a Smart Scheme row, a comment), then the command runs, once a press (not
 * while the key repeats, or while an input method is still composing).
 */
export function fieldKeyHandler(h: FieldKeyHooks): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
    const name = fieldFileCommand(e.target, chordOf(e), (chord) => fileKeyAction(chord, h.mode(), (ctx, c) => h.lookup(ctx, c, e)));
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    (e.target as HTMLElement).dispatchEvent(new Event('change', { bubbles: true }));
    h.flush();
    h.run(name);
  };
}
