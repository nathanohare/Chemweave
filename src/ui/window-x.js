// One way to close every window: an × at the top right of its title row, and Esc. (UI audit
// 2026-11-16, U12: some windows had an ×, some only a Close button in the bottom row.)
/** Add the × to a window's title row; Esc closes the window too, whether or not it is modal. */
export function addCloseX(d, head, close = () => d.close()) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'win-x';
    x.title = 'Close (Esc)';
    x.setAttribute('aria-label', 'Close');
    x.textContent = '×';
    x.addEventListener('click', () => close());
    head.append(x);
    // (a click on plain text, or on a button the click takes away, as a list drawn again does, leaves the
    // keys on the window: Esc still closes it)
    if (!d.hasAttribute('tabindex'))
        d.tabIndex = -1;
    d.addEventListener('click', () => { if (d.open && (!document.activeElement || document.activeElement === document.body))
        d.focus({ preventScroll: true }); });
    d.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented)
            return;
        // (a list or tip the window opened closes first; a modal window's own Esc is the browser's)
        if (e.target?.closest?.('.menu, .info-pop'))
            return;
        e.preventDefault();
        close();
    });
    return x;
}
