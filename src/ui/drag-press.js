/**
 * Whether a press starts a drag (a window by its title, a pane by its edge): the main button
 * only. A right-click doesn't carry anything along, and neither does Control-click on a Mac,
 * which arrives as the main button but is that system's right-click: its shortcut menu takes the
 * release, so a drag started by it would never end.
 */
export function dragPress(e, mac = onMac()) {
    return e.button === 0 && !(mac && e.ctrlKey);
}
function onMac() {
    return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}
