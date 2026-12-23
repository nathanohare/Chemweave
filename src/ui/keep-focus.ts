// The keyboard's place in a window that draws parts of itself again (Customize Toolboxes, Customize the Ribbon).

/** One kind of thing in the window that can hold the focus: its selector, and the data attribute that names each. */
export type FocusKind = readonly [selector: string, name: string];

/**
 * Draw part of window `d` again without losing the keyboard's place: what had the focus is found
 * again among what was drawn, or else the window itself takes it. (Left on the page behind, the next
 * key would not reach the window at all, and Ctrl+Z there takes back its last change.)
 */
export function keepFocusIn(d: HTMLDialogElement, kinds: readonly FocusKind[], redraw: () => void, focus: (el: HTMLElement) => void = (el) => el.focus({ preventScroll: true })): void {
  const had = document.activeElement;
  const was = had && d.contains(had) ? kinds.map(([sel, name]) => ({ sel, name, value: had.closest<HTMLElement>(sel)?.dataset[name] })).find((k) => k.value !== undefined) : undefined;
  redraw();
  const now = document.activeElement;
  if (!d.open || (now && now !== document.body && !(d.contains(now) && (now.matches(':disabled') || now.closest('[hidden]'))))) return;
  const again = was && [...d.querySelectorAll<HTMLElement>(was.sel)].find((el) => el.dataset[was.name] === was.value && !el.matches(':disabled'));
  if (again) focus(again); else d.focus({ preventScroll: true });
}
