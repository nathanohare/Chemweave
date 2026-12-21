// A box that is left by pressing the mouse on something else gives its `change` while the button is
// still down. A window that draws itself again then takes the thing pressed away before its click,
// and the click does nothing. Work that draws a window again goes through afterPress.

/** Whether the mouse (or a finger) is down now. */
let down = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { down = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { down = false; }, true);
}

/** Do `f` now, or, while the mouse is down, once it is let go and what was pressed has had its click. */
export function afterPress(f: () => void): void {
  if (!down) { f(); return; }
  const go = () => {
    for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, go, true);
    setTimeout(f, 0);
  };
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, go, true);
}
