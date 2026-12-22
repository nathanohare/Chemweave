// A box that is left by pressing the mouse on something else gives its `change` while the button is
// still down. A window that draws itself again then takes the thing pressed away before its click,
// and the click does nothing. Work that draws a window again goes through afterPress.

/** Hear a press end: let go, taken over by a drag or scroll, or the app's window left with it still down. */
function onRelease(f: () => void): () => void {
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, f, true);
  // (not on its way down: a box losing the keys is a blur too, and it doesn't rise to the window)
  window.addEventListener('blur', f);
  return () => {
    for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, f, true);
    window.removeEventListener('blur', f);
  };
}

/** Whether the mouse (or a finger) is down now. */
let down = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { down = true; }, true);
  onRelease(() => { down = false; });
}

/** Do `f` now, or, while the mouse is down, once it is let go and what was pressed has had its click. */
export function afterPress(f: () => void): void {
  if (!down) { f(); return; }
  const stop = onRelease(() => { stop(); setTimeout(f, 0); });
}
