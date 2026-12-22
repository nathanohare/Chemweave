// Where a settings window opens. Normally each one floats over the program on its own; the
// Settings window can instead ask for the next one to open inside its page area, so Hotkeys,
// Colour Palettes, Scheme Settings and the rest are pages of one window while their menu items
// still open them.
let host = null;
/** Open the next settings window inside `el` (once), rather than over the program. */
export function hostNextDialog(el) {
    host = el;
}
/** Show a window: inside the Settings window's page area when it asked for it, or over the program. */
export function showDialog(d) {
    const h = host;
    host = null;
    if (h?.isConnected) {
        d.classList.add('embedded');
        h.replaceChildren(d);
        // (a page takes no focus as it opens: the keys stay in Find a setting, on the page's name or on
        // Apply. Opened by its attribute, as show() would focus the page's first box and scroll it into
        // view: the page starts at its top)
        if (!d.open)
            d.setAttribute('open', '');
        // (the keys were on something of the page before, now gone: they go to the Settings window)
        if (!document.activeElement || document.activeElement === document.body)
            h.closest('dialog')?.focus({ preventScroll: true });
        return;
    }
    if (d.classList.contains('embedded')) {
        if (d.open)
            d.close();
        d.classList.remove('embedded');
        document.body.append(d);
    }
    else if (!d.isConnected)
        document.body.append(d);
    if (!d.open)
        d.showModal();
}
let previews = null;
/** Where a settings page shows its preview: the Settings window's right-hand pane (null: none, show it in the page). */
export function setPreviewSlot(el) {
    previews = el;
}
/**
 * A place for a page's preview, titled: the Settings window's right-hand pane when the page is
 * in it, or null (the page then shows its preview itself).
 */
export function previewSlot(title, wide = false) {
    const p = previews;
    if (!p?.isConnected)
        return null;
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
