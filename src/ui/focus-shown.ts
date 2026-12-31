// The keyboard for a tab that comes to the front: taken once its page is drawn, but not from a box someone went to meanwhile.

/** Whether an element takes typing. */
const takesTyping = (e: Element): boolean => /^(?:INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || (e as HTMLElement).isContentEditable;

/** Call `take` at the next frame, unless a box to type in was gone to since, or one in an open window (that of templates, say) has the keyboard. */
export function focusWhenShown(take: () => void): void {
  const had = document.activeElement;
  requestAnimationFrame(() => {
    const at = document.activeElement;
    if (at && takesTyping(at) && (at !== had || at.closest('dialog[open]'))) return;
    take();
  });
}
