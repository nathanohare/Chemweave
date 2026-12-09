// A group of buttons that act as radio buttons (role="radio" in a role="radiogroup"): one tab stop
// for the group (the chosen button, or the first when none is chosen), and the arrow keys move the
// choice to the next or previous button that can be used, as native radio buttons do. Shared by the
// d-Orbital Splitting window and the diagram pane's Spin buttons.

/** Tab goes to `current` only (the others are reached with the arrow keys); with none, to the first button that can be used. */
export function rovingTabStop(buttons: readonly HTMLButtonElement[], current: HTMLButtonElement | null | undefined): void {
  const stop = current && !current.disabled ? current : buttons.find((b) => !b.disabled);
  for (const b of buttons) b.tabIndex = b === stop ? 0 : -1;
}

/**
 * Arrow keys on a button of the group choose (click) and focus the next button that can be used
 * (Right and Down) or the previous (Left and Up), wrapping round. `buttons` is read when a key is
 * pressed, so buttons added later are included.
 */
export function radioArrowKeys(group: HTMLElement, buttons: () => readonly HTMLButtonElement[]): void {
  group.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    const all = buttons();
    const at = all.indexOf(e.target as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    for (let k = 1; k < all.length; k++) {
      const next = all[(at + step * k + all.length * k) % all.length];
      if (next.disabled) continue;
      next.click();
      next.focus();
      return;
    }
  });
}
