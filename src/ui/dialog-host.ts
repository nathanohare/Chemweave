// Where a settings window opens. Normally each one floats over the program on its own; the
// Settings window can instead ask for the next one to open inside its page area, so Hotkeys,
// Colour Palettes, Scheme Settings and the rest are pages of one window while their menu items
// still open them.

let host: HTMLElement | null = null;

/** Open the next settings window inside `el` (once), rather than over the program. */
export function hostNextDialog(el: HTMLElement | null): void {
  host = el;
}

/** Show a window: inside the Settings window's page area when it asked for it, or over the program. */
export function showDialog(d: HTMLDialogElement): void {
  const h = host;
  host = null;
  if (h?.isConnected) {
    d.classList.add('embedded');
    h.replaceChildren(d);
    // (a page takes no focus as it opens: the keys stay in Find a setting, on the page's name or on
    // Apply, and the page starts at its top rather than scrolled to its first box)
    const had = document.activeElement;
    if (!d.open) d.show();
    const back = had instanceof HTMLElement && had !== document.body && had.isConnected ? had : h.closest('dialog');
    if (document.activeElement !== back) back?.focus({ preventScroll: true });
    return;
  }
  if (d.classList.contains('embedded')) {
    if (d.open) d.close();
    d.classList.remove('embedded');
    document.body.append(d);
  } else if (!d.isConnected) document.body.append(d);
  if (!d.open) d.showModal();
}

let previews: HTMLElement | null = null;

/** Where a settings page shows its preview: the Settings window's right-hand pane (null: none, show it in the page). */
export function setPreviewSlot(el: HTMLElement | null): void {
  previews = el;
}

/**
 * A place for a page's preview, titled: the Settings window's right-hand pane when the page is
 * in it, or null (the page then shows its preview itself).
 */
export function previewSlot(title: string, wide = false): HTMLElement | null {
  const p = previews;
  if (!p?.isConnected) return null;
  p.hidden = false;
  // (a page whose preview has more to show, such as Drawing Style's, gets a wider column)
  p.classList.toggle('wide', wide);
  p.closest('dialog')?.classList.add('with-preview');
  const h = document.createElement('h3');
  h.textContent = title;
  const body = document.createElement('div');
  body.className = 'sw-preview';
  p.replaceChildren(h, body);
  return body;
}
