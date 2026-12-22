// The file's own keys (Save, Save As, Open, New, Print, Close, the next and previous tab) work
// from any text box, as in Office: the speaker notes, Outline View, a Smart Scheme row, a comment,
// the Find box, text typed on the drawing. Not in a window (the keys wait until it is closed), and
// not in a document's text or a sheet's cells, whose own keys already send them (Excel ignores
// Ctrl+S while a cell is being typed in).
import { chordOf } from './keymap';
/** The commands the file keys run from a text box. */
export const FIELD_FILE_KEYS = new Set(['save', 'save-as', 'open', 'new', 'new-slides', 'print', 'close-tab', 'next-tab', 'prev-tab', 'autosave']);
/** Places whose text boxes keep the file keys to themselves (or send them on their own). */
const NOT_FROM = 'dialog, .menu, .menu-wrap, #backstage, #sheet-pane, .doc-input';
/** Is this a box being typed in (not a check box, button or slider)? */
export function isTypingField(t) {
    const el = t;
    if (!el || !el.tagName)
        return false;
    // (isContentEditable, or the attribute where the page can't work it out)
    if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.getAttribute?.('contenteditable') === 'true')
        return true;
    return el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(el.type);
}
/**
 * The file command a key pressed in a text box runs (`lookup` gives the action set for a chord
 * among the app's commands, such as "command save"), or null when the box keeps the key.
 */
export function fieldFileCommand(target, chord, lookup) {
    if (!chord || !/^(Ctrl|Meta|Cmd)\+/.test(chord) || !isTypingField(target) || target.closest(NOT_FROM))
        return null;
    const act = lookup(chord);
    const name = act?.startsWith('command ') ? act.slice(8) : null;
    return name && FIELD_FILE_KEYS.has(name) ? name : null;
}
/** Text boxes left alone when a tab is left: a window's, the File page's, and a document's text, which its own mode puts away. */
const NOT_LEFT = 'dialog, #backstage, .doc-input';
/**
 * Leave the text box being typed in (a ribbon or panel box, a comment, a sheet's text box), so it
 * puts what was typed where it was typed. Called while the tab being left still shows: a box left
 * to lose the focus by itself does so once the next tab is showing, and its "change" went into that one.
 */
export function leaveTypedBox(root = document) {
    const at = root.activeElement;
    if (isTypingField(at) && !at.closest(NOT_LEFT))
        at.blur();
}
/** What a text box held when the keys came to it (or its text was last taken), and whether anything was typed since. */
const typedIn = new WeakMap();
const heldBy = (el) => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el.value : el.innerHTML);
/** The box's text counts as nothing of its own to undo from here on: it was just used (Replace All) or saved. */
export function settleField(el) { typedIn.set(el, { was: heldBy(el), typed: false }); }
/**
 * Does Undo (or Redo) belong to the text box the keys are in? It does while the box holds something
 * typed in it since the keys came to it; a box nobody has typed in has nothing to undo, so the key
 * is the project's or document's. Undone back to what it held, only its Redo is still its own.
 */
export function fieldKeepsUndo(el, redo = false) {
    const s = typedIn.get(el);
    return !s || (s.typed && (redo || heldBy(el) !== s.was));
}
/** Is this key Undo or Redo? (main.ts sets `of` to the keys chosen for them.) */
export const historyKeys = {
    of: (e) => {
        const k = e.key.toLowerCase();
        return !(e.ctrlKey || e.metaKey) || e.altKey ? null : k === 'y' || (k === 'z' && e.shiftKey) ? 'redo' : k === 'z' ? 'undo' : null;
    },
};
/** Watch the text boxes under `root` for fieldKeepsUndo. */
export function watchFieldTyping(root = document) {
    root.addEventListener('focusin', (e) => { if (isTypingField(e.target))
        settleField(e.target); }, true);
    root.addEventListener('input', (e) => {
        if (!isTypingField(e.target))
            return;
        const s = typedIn.get(e.target);
        if (s)
            s.typed = true;
    }, true);
    // (a box's value taken with the keys still in it: Enter)
    root.addEventListener('change', (e) => { if (isTypingField(e.target))
        settleField(e.target); }, true);
}
/**
 * The window's handler (capture phase) for the file keys pressed in a text box: what is typed
 * goes in first (the box is sent "change", as a box that takes its text when changed or left
 * does: Outline View, a Smart Scheme row, a comment), then the command runs, once a press (not
 * while the key repeats, or while an input method is still composing).
 */
export function fieldKeyHandler(h) {
    return (e) => {
        if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.isComposing)
            return;
        const name = fieldFileCommand(e.target, chordOf(e), (c) => (h.slides() ? h.lookup('slides', c) : null) ?? h.lookup('command', c));
        if (!name)
            return;
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat)
            return;
        e.target.dispatchEvent(new Event('change', { bubbles: true }));
        h.flush();
        h.run(name);
    };
}
