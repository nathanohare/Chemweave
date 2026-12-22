// Block user edits on the window once closing (or restarting for an update) has passed the
// unsaved-changes check, so nothing typed while settings, recovery copies, restart copies or
// Word snapshots finish is lost unasked.
const BLOCKED_EVENTS = [
    'keydown', 'keypress', 'keyup', 'beforeinput', 'input',
    'paste', 'cut', 'drop', 'pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu',
];
/**
 * Stop input on the window until the returned function is called. With `allowInside` (a CSS
 * selector, such as `dialog.update-restart`), controls inside a matching element stay usable
 * while everything else is made inert and window-level shortcuts are stopped.
 */
export function blockWindowInput(win = window, doc = document, allowInside) {
    const active = doc.activeElement;
    if (active instanceof HTMLElement && (!allowInside || !active.closest(allowInside)))
        active.blur();
    const inerted = [];
    if (doc.body) {
        if (!allowInside) {
            if (!doc.body.inert) {
                doc.body.inert = true;
                inerted.push(doc.body);
            }
        }
        else {
            for (const el of doc.body.children) {
                if (el instanceof HTMLElement && !el.matches(allowInside) && !el.inert) {
                    el.inert = true;
                    inerted.push(el);
                }
            }
        }
    }
    const stop = (e) => {
        if (allowInside && e.target instanceof Element && e.target.closest(allowInside))
            return;
        e.preventDefault();
        e.stopImmediatePropagation();
    };
    for (const ev of BLOCKED_EVENTS)
        win.addEventListener(ev, stop, true);
    let on = true;
    return () => {
        if (!on)
            return;
        on = false;
        for (const ev of BLOCKED_EVENTS)
            win.removeEventListener(ev, stop, true);
        for (const el of inerted)
            el.inert = false;
    };
}
