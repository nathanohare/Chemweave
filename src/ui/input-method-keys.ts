// While a word is typed with an input method (Japanese, Chinese, Korean, a dead-key accent), Enter
// accepts it, Escape drops it, and the arrows, Tab and Space choose among its candidates. Those
// presses belong to the input method: a window that took such an Enter for its own inserted half-typed
// text, and a box that took such an Escape threw the text away. They are stopped here, before any box or
// window hears of them, so a new box can't forget to ask. The input method itself still gets them (the
// press isn't canceled), and what it types arrives as input as usual.

// duplicate-ok: MOVE_KEYS (ui-inspector.ts) is which keys work the element picker, another question that may change on its own
const THEIRS = new Set(['Enter', 'Escape', 'Tab', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/** Whether a key press belongs to an input method (Safari sends the Enter that accepts a word after the word has ended, marked only by keyCode 229). */
export const inputMethodKey = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

/** Stop those presses at the window, first of all; returns a function that takes this off. */
export function guardInputMethodKeys(w: Window = window): () => void {
  const guard = (e: KeyboardEvent) => { if (THEIRS.has(e.key) && inputMethodKey(e)) e.stopImmediatePropagation(); };
  w.addEventListener('keydown', guard, true);
  return () => w.removeEventListener('keydown', guard, true);
}

guardInputMethodKeys();
