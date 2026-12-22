// The two icon sets (Settings ▸ Preferences ▸ Icon set). "New" draws every command in the one
// style of icon-set.ts, as picked on the icon redesign pages; "Classic" keeps the simple line
// drawings the Canvas toolboxes had before, which are closest to ChemDraw's.
//
// Today's drawings are spread over many files (the toolboxes, the Canvas ribbon, menus, the
// animation gallery), so rather than editing each, the new set swaps them as they are put on the
// screen: each <svg> whose markup is one of today's drawings gets the new drawing instead
// (icon-picks.ts lists them by the hash of their markup). Switching back to Classic puts the old
// drawings back. Ribbon buttons that were words only, and folded groups that had no picture, get
// their new pictures in both sets (icon-set.ts and ribbon-fit.ts), since Classic never had any.
import { ICON_SWAPS } from './icon-picks';
export const ICON_SET_NAMES = ['new', 'classic'];
/** A drawing's markup with its spacing made even, so the same drawing always hashes the same. */
export function normaliseIcon(markup) {
    return markup.replace(/\s+/g, ' ').replace(/> </g, '><').trim();
}
/** A short hash (FNV-1a, base 36) of a drawing's markup, as icon-picks.ts keys them. */
export function iconHash(markup) {
    const s = normaliseIcon(markup);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
}
/** The attributes of the old drawing's <svg> that the new one drops (it is coloured by class). */
const OLD_ATTRS = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity'];
const OLD_MARKUP = new Map();
/** The words of the button or menu item an icon sits on (its tooltip, name and text). */
function labelOf(svg) {
    const host = svg.closest('button, [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [title], [aria-label]');
    if (!host)
        return '';
    return `${host.getAttribute('title') ?? ''} ${host.getAttribute('aria-label') ?? ''} ${host.textContent ?? ''}`;
}
/** Give one <svg> its new drawing, if it shows one of today's drawings. */
export function swapIcon(svg) {
    if (svg.hasAttribute('data-ic-new'))
        return false;
    const html = svg.innerHTML;
    if (!html || html.length > 6000)
        return false;
    const key = iconHash(html);
    const list = ICON_SWAPS[key];
    if (!list)
        return false;
    let pick = list.find((s) => !s.only);
    if (list.some((s) => s.only)) {
        const words = labelOf(svg);
        pick = list.find((s) => s.only && words.includes(s.only)) ?? pick;
    }
    if (!pick)
        return false;
    OLD_MARKUP.set(key, html);
    const old = { key, attrs: [...svg.attributes].map((a) => [a.name, a.value]) };
    for (const a of OLD_ATTRS)
        svg.removeAttribute(a);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.classList.add('ci-ic');
    svg.setAttribute('data-ic-new', JSON.stringify(old));
    svg.innerHTML = pick.d;
    return true;
}
/** Put a swapped <svg> back to today's drawing. */
function restoreIcon(svg) {
    let old;
    try {
        old = JSON.parse(svg.getAttribute('data-ic-new') ?? '');
    }
    catch {
        return;
    }
    if (!old || typeof old.key !== 'string' || !Array.isArray(old.attrs))
        return;
    const html = OLD_MARKUP.get(old.key);
    if (html === undefined)
        return;
    for (const a of [...svg.attributes])
        svg.removeAttribute(a.name);
    for (const [n, v] of old.attrs)
        if (typeof n === 'string' && !/^on/i.test(n))
            svg.setAttribute(n, String(v));
    svg.innerHTML = html;
}
/** Swap every drawing under `root` (and root itself). */
export function swapIcons(root) {
    let n = 0;
    if (root instanceof SVGElement && root.tagName.toLowerCase() === 'svg')
        return swapIcon(root) ? 1 : 0;
    for (const s of root.querySelectorAll('svg'))
        if (swapIcon(s))
            n++;
    return n;
}
let current = 'new';
let watcher = null;
/** The icon set showing now. */
export function iconSet() {
    return current;
}
/**
 * Show the new icon set or the classic one. The new one also watches the page, so drawings put
 * on the screen later (a toolbox opening, a menu, a dialog) get theirs too.
 */
export function setIconSet(name, root = document) {
    current = name;
    root.documentElement.dataset.iconSet = name;
    if (name === 'classic') {
        watcher?.disconnect();
        watcher = null;
        for (const s of root.querySelectorAll('svg[data-ic-new]'))
            restoreIcon(s);
        return;
    }
    swapIcons(root.body ?? root);
    if (watcher || typeof MutationObserver === 'undefined')
        return;
    watcher = new MutationObserver((records) => {
        for (const r of records) {
            // a drawing changed in place (its markup set again): check that <svg> once more
            const inSvg = r.target instanceof Element ? r.target.closest('svg') : null;
            if (inSvg) {
                if (!inSvg.hasAttribute('data-ic-new'))
                    swapIcon(inSvg);
                continue;
            }
            for (const n of r.addedNodes)
                if (n instanceof Element)
                    swapIcons(n);
        }
    });
    watcher.observe(root.body ?? root.documentElement, { childList: true, subtree: true });
}
