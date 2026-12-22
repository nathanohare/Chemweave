// The window's title bar (desktop app only). With View > Window and Colors > Title Bar in Menu Bar
// on, the system's title bar is taken away and the menu bar takes its place: its empty parts move
// the window and a double-click maximizes it, so the program gains a row of height. On Windows and
// Linux the window's buttons (minimize, maximize, close) are drawn at its right end; on a Mac the
// system's own red, yellow and green buttons stay at its left (src-tauri/src/lib.rs mac_title_bar).
import { invoke, isTauri } from '@tauri-apps/api/core';
import { availableMonitors, getCurrentWindow } from '@tauri-apps/api/window';
import { setModalTitleStrip, setOffScreen } from './modal-guard';
const svg = (body) => `<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1">${body}</svg>`;
const ICONS = {
    min: svg('<path d="M0 5.5h10"/>'),
    max: svg('<rect x="0.5" y="0.5" width="9" height="9"/>'),
    restore: svg('<rect x="0.5" y="2.5" width="7" height="7"/><path d="M2.5 2.5V0.5h7v7h-2"/>'),
    close: svg('<path d="M0.5 0.5l9 9M9.5 0.5l-9 9"/>'),
};
let controls = null;
/**
 * The Mac desktop app (not an iPad, whose WebKit also says "Mac"): there the window keeps the
 * system's own red, yellow and green buttons at the top left, over the menu bar, instead of
 * drawing Windows-style ones at the right (maintainer, 2026-11-26).
 */
const macLights = () => isTauri() && typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) && !(navigator.maxTouchPoints > 1);
let place = 'system';
/** Show Maximize or Restore Down on every set of window buttons (the menu bar's and each window's). */
async function showMaxAll() {
    const big = await getCurrentWindow().isMaximized().catch(() => false);
    for (const max of document.querySelectorAll('.win-controls .win-max')) {
        max.innerHTML = big ? ICONS.restore : ICONS.max;
        max.title = big ? 'Restore Down' : 'Maximize';
        max.setAttribute('aria-label', max.title);
    }
}
/** A set of the window's buttons: Minimize, Maximize (Restore Down when maximized) and Close. */
function makeWindowButtons() {
    const w = getCurrentWindow();
    const box = document.createElement('div');
    box.className = 'win-controls';
    const button = (cls, label, icon, act) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `win-btn ${cls}`;
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = icon;
        b.addEventListener('click', () => { act().catch(() => { }); });
        box.append(b);
        return b;
    };
    button('win-min', 'Minimize', ICONS.min, () => w.minimize());
    button('win-max', 'Maximize', ICONS.max, () => w.toggleMaximize().then(showMaxAll));
    // closing asks about unsaved work as the system's close button does (onCloseRequested)
    button('win-close', 'Close', ICONS.close, () => w.close());
    return box;
}
/** The window buttons in the menu bar, made the first time they are needed. */
function windowButtons(header) {
    if (controls)
        return controls;
    controls = makeWindowButtons();
    header.append(controls);
    void getCurrentWindow().onResized(() => { void showMaxAll(); });
    void showMaxAll();
    return controls;
}
/**
 * A modal window's copy of the title strip. A modal window makes the rest of the page inert, the
 * menu bar's buttons and the strip that moves the program with it, so each modal window carries
 * its own copy at the top of the program (src/ui/modal-guard.ts).
 */
function modalStrip() {
    const strip = document.createElement('div');
    strip.setAttribute('data-tauri-drag-region', '');
    // (on a Mac the system's own buttons stay over everything: the strip only moves the window)
    if (macLights())
        return strip;
    const box = makeWindowButtons();
    // (like the system's title bar, its buttons are for the mouse: Tab stays among the window's own controls)
    for (const b of box.querySelectorAll('button'))
        b.tabIndex = -1;
    // (in the menu bar's own colors: a window sets its own colors for what is inside it)
    const header = document.querySelector('header');
    if (header) {
        const cs = getComputedStyle(header);
        box.style.backgroundColor = cs.backgroundColor;
        box.style.color = cs.color;
    }
    strip.append(box);
    void showMaxAll();
    return strip;
}
/** How tall the menu bar is, for the modal windows' title strip. */
function stripHeight(header) {
    const h = header.getBoundingClientRect().height;
    return h > 0 ? Math.min(h, 40) : 32;
}
/**
 * Tell the modal windows how much of the program is off the screen, so they open in the part that
 * is on it. Checked when the program is moved, resized or moved to a screen with another scale.
 */
let watchingScreen = false;
function watchScreen() {
    if (watchingScreen)
        return;
    watchingScreen = true;
    const w = getCurrentWindow();
    let timer = 0;
    let asked = 0;
    const measure = async () => {
        const n = ++asked;
        try {
            const [pos, size, mons] = await Promise.all([w.innerPosition(), w.innerSize(), availableMonitors()]);
            if (n !== asked)
                return; // (a later check is on its way)
            if (!mons.length || !size.width || !size.height) {
                setOffScreen(null);
                return;
            }
            // the part of the program on some screen: the box round its parts on each screen's work area
            // (taskbar and dock left out), so a program spread over two screens counts as all on
            let top = Infinity, left = Infinity, bottom = -Infinity, right = -Infinity;
            for (const m of mons) {
                const a = m.workArea ?? { position: m.position, size: m.size };
                const t = Math.max(pos.y, a.position.y), l = Math.max(pos.x, a.position.x);
                const b = Math.min(pos.y + size.height, a.position.y + a.size.height), r = Math.min(pos.x + size.width, a.position.x + a.size.width);
                if (b <= t || r <= l)
                    continue;
                top = Math.min(top, t);
                left = Math.min(left, l);
                bottom = Math.max(bottom, b);
                right = Math.max(right, r);
            }
            if (!Number.isFinite(top)) {
                setOffScreen(null);
                return;
            }
            // (CSS pixels per physical pixel: the screen's scale and View > Interface Size both count)
            const k = window.innerWidth / size.width;
            // (a maximized window may hang a few pixels past the work area: not "off the screen")
            const edge = (px) => (px * k < 12 ? 0 : px * k);
            setOffScreen({
                top: edge(top - pos.y),
                left: edge(left - pos.x),
                bottom: edge(pos.y + size.height - bottom),
                right: edge(pos.x + size.width - right),
            });
        }
        catch {
            if (n === asked)
                setOffScreen(null);
        }
    };
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void measure(), 120); };
    void w.onMoved(soon).catch(() => { });
    void w.onResized(soon).catch(() => { });
    void w.onScaleChanged(soon).catch(() => { });
    void measure();
}
/**
 * The row the window's buttons sit at the end of instead of the menu bar: the ribbon's row of tabs
 * when the menus are in the File tab and there is no title row (main.ts placeOneRow), or null for
 * the menu bar. That row then moves the window too, by its empty parts.
 */
let buttonsRow = null;
/**
 * How a row moves the window: "deep" makes every part of it that is not a control do so (Tauri
 * skips buttons, links, fields and elements with an interactive role, such as the open files'
 * tabs). A bare data-tauri-drag-region works only where the row itself is clicked, not on the
 * groups inside it, so most of the gaps in the menu bar did nothing (found on a Mac).
 */
const DRAG = 'deep';
export function placeWindowButtons(row) {
    if (buttonsRow && buttonsRow !== row)
        buttonsRow.removeAttribute('data-tauri-drag-region');
    buttonsRow = row;
    putButtons();
}
function putButtons() {
    const header = document.querySelector('header');
    if (!isTauri() || !controls || !header)
        return;
    const own = place === 'app';
    // (the row at the top of the window, which leaves room for a Mac's own buttons at its left)
    header.classList.toggle('lights-row', own && !buttonsRow);
    for (const r of document.querySelectorAll('.lights-row'))
        if (r !== header && r !== buttonsRow)
            r.classList.remove('lights-row');
    buttonsRow?.classList.toggle('lights-row', own);
    if (buttonsRow && own) {
        buttonsRow.setAttribute('data-tauri-drag-region', DRAG);
        if (buttonsRow.lastElementChild !== controls)
            buttonsRow.append(controls);
    }
    else {
        buttonsRow?.removeAttribute('data-tauri-drag-region');
        if (controls.parentElement !== header)
            header.append(controls);
    }
}
/** The title bar's changes one after another: a second change made while the first is still asking the window to change would otherwise mix its calls in with the first's. */
let titleBarWork = Promise.resolve();
/** Put the title bar where it goes. Only the desktop app has one; the web page leaves it alone. */
export function placeTitleBar(where) {
    place = where;
    const run = titleBarWork.then(() => applyTitleBar(where));
    titleBarWork = run.catch(() => { });
    return run;
}
async function applyTitleBar(where) {
    const header = document.querySelector('header');
    document.querySelector('[data-cmd="title-bar-in-menu"]')?.setAttribute('aria-checked', String(where === 'app'));
    if (!isTauri() || !header)
        return;
    const own = where === 'app';
    document.body.classList.toggle('own-title-bar', own);
    const mac = macLights();
    document.body.classList.toggle('mac-lights', own && mac);
    // the empty parts of the menu bar (and the program's name, and the tabs' row) move the window
    for (const el of [header, header.querySelector('h1.app-name'), document.querySelector('#tabs')]) {
        if (!el)
            continue;
        if (own)
            el.setAttribute('data-tauri-drag-region', DRAG);
        else
            el.removeAttribute('data-tauri-drag-region');
    }
    // (but not the menus that drop down from it: their gaps and lines are part of the menu)
    for (const el of header.querySelectorAll('.menu, [role="menu"]')) {
        if (own)
            el.setAttribute('data-tauri-drag-region', 'false');
        else
            el.removeAttribute('data-tauri-drag-region');
    }
    windowButtons(header).hidden = !own || mac;
    putButtons();
    setModalTitleStrip(own ? modalStrip : null, own ? stripHeight(header) : 0);
    watchScreen();
    if (mac)
        await invoke('mac_title_bar', { own }).catch(() => { });
    else {
        await getCurrentWindow().setDecorations(!own).catch(() => { });
        // (KDE Plasma under Wayland still draws its own title bar until the window takes over its decorations)
        if (/Linux/.test(navigator.platform))
            await invoke('linux_title_bar', { own }).catch(() => { });
    }
}
export const titleBarPlace = () => place;
/** A copy of the window's buttons and the strip that moves the window, for a page that covers the row holding them (the File tab's), or null when the system's title bar shows or in the web app. */
export function pageTitleStrip() {
    return isTauri() && place === 'app' && buttonsRow ? modalStrip() : null;
}
