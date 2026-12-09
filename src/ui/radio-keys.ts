// A group of buttons that act as radio buttons (role="radio" in a role="radiogroup"): one tab stop
// for the group (the chosen button, or the first when none is chosen), and the arrow keys move the
// choice to the next or previous button that can be used, as native radio buttons do. Shared by the
// d-Orbital Splitting window, the diagram pane's Spin buttons and the other groups of such buttons
// (radioGroup).

/** Tab goes to `current` only (the others are reached with the arrow keys); with none, to the first button that can be used. */
export function rovingTabStop(buttons: readonly HTMLButtonElement[], current: HTMLButtonElement | null | undefined): void {
  const stop = current && !off(current) ? current : buttons.find((b) => !off(b));
  for (const b of buttons) b.tabIndex = b === stop ? 0 : -1;
}

/** Whether a group is laid out right to left (an Arabic or Hebrew page), where Left goes forward. */
function rightToLeft(el: HTMLElement): boolean {
  const dir = el.closest('[dir]')?.getAttribute('dir')?.toLowerCase();
  if (dir === 'rtl' || dir === 'ltr') return dir === 'rtl';
  return typeof getComputedStyle === 'function' && getComputedStyle(el).direction === 'rtl';
}

/**
 * Whether a button isn't shown: hidden, or display: none (its own or a parent's, up to the group),
 * or laid out at no size at all (where the page is laid out: a test's page without layout gives
 * every element no size, so the size is only asked of an element with some rectangles there).
 */
function unseen(b: HTMLElement, group: HTMLElement | null): boolean {
  for (let el: HTMLElement | null = b; el; el = el === group ? null : el.parentElement) {
    if (el.hidden) return true;
    if (typeof getComputedStyle === 'function' && getComputedStyle(el).display === 'none') return true;
  }
  const rects = b.getClientRects?.();
  return !!rects && rects.length > 0 && [...rects].every((r) => r.width === 0 && r.height === 0);
}

/** Whether a radio button can't be chosen now: disabled, or not shown (within `group`). */
const off = (b: HTMLElement, group: HTMLElement | null = null): boolean => (b as HTMLButtonElement).disabled === true || b.getAttribute('aria-disabled') === 'true' || unseen(b, group);

/**
 * Arrow keys on a button of the group choose (click) and focus the next button that can be used
 * and is shown (Right and Down) or the previous (Left and Up), wrapping round; in a group laid out right to
 * left, Left is the next and Right the previous, as native radio buttons go. `buttons` is read
 * when a key is pressed, so buttons added later are included.
 */
export function radioArrowKeys(group: HTMLElement, buttons: () => readonly HTMLElement[]): void {
  group.addEventListener('keydown', (e) => {
    const across = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const step = across ? (rightToLeft(group) ? -across : across) : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const all = buttons();
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    for (let k = 1; k < all.length; k++) {
      const next = all[(at + step * k + all.length * k) % all.length];
      if (off(next, group)) continue;
      next.click();
      next.focus();
      return;
    }
  });
}

/**
 * A group of role="radio" buttons made to work as radio buttons from the keyboard: the arrow keys
 * (radioArrowKeys), and one tab stop, the chosen button (aria-checked="true") or else the first
 * that can be used, kept as the choice changes and buttons come and go. For groups whose buttons
 * only say which is chosen by aria-checked.
 */
export function radioGroup(group: HTMLElement): void {
  if (!group.getAttribute('role')) group.setAttribute('role', 'radiogroup');
  const buttons = () => [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  radioArrowKeys(group, buttons);
  const sync = () => {
    const all = buttons();
    const on = all.find((b) => b.getAttribute('aria-checked') === 'true' && !off(b, group)) ?? all.find((b) => !off(b, group));
    for (const b of all) { const t = b === on ? 0 : -1; if (b.tabIndex !== t) b.tabIndex = t; }
  };
  sync();
  if (typeof MutationObserver === 'function') new MutationObserver(sync).observe(group, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'disabled', 'aria-disabled', 'hidden', 'style', 'class'] });
}
