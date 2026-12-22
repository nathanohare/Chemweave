// Files dropped and clipboards pasted on the window: what the window's own listeners do with them,
// once the parts of the page that take drops and pastes themselves have had theirs.
/** Drops whose files a part of the page took (the SI Project's report boxes, manuscript and attachments). */
const taken = new WeakSet();
/**
 * A drop zone that used the files of this drop says so, so the window doesn't open or place them
 * as well. (Not `preventDefault()` alone: many parts of the page cancel every drop on them, files
 * or not, and the window must still take those files.)
 */
export function markFilesTaken(e) {
    taken.add(e);
}
/** Did a drop zone take this drop's files? */
export const filesTaken = (e) => taken.has(e);
/** Files that open in a tab of their own, whatever is in them (never placed as a picture). */
const OPENS_AS_FILE = /\.(cdxml|cdx|cds|mol|mdl|rxn|mrv|ket|cml|json|pptx|xlsx|xlsm|xls|ods|docx|csv|tsv|txt|sdf?)$/i;
/** Could this file be placed as a picture (going by its name; its bytes decide after)? */
export const mayBePicture = (name) => !OPENS_AS_FILE.test(name);
/**
 * Whether a file dropped from a place on disk opens by that place, unread here, as File ▸ Open opens
 * it: a file that opens in a tab whatever is in it, or one opened only by where it is (`byPath`: an
 * SI project file). Anything else is read first, as it may be a picture to place.
 */
export const dropOpensByPath = (name, path, byPath) => !!path && (!mayBePicture(name) || byPath);
/**
 * Why a dropped file could not be opened, in a few words: the desktop app's message without its own
 * "Could not read <path>: " and with the path itself as "it" (the file's name is said once, by
 * `dropFailureMessage`).
 */
export function dropFailureReason(err, path) {
    let why = (err instanceof Error ? err.message : String(err)).trim();
    if (path) {
        const own = `Could not read ${path}: `;
        if (why.startsWith(own))
            why = why.slice(own.length);
        else if (why.startsWith(path + ' '))
            why = 'it' + why.slice(path.length);
    }
    return why.endsWith('.') ? why.slice(0, -1) : why;
}
/** One message for all the files of a drop that could not be opened (none when there are none). */
export function dropFailureMessage(failed) {
    if (!failed.length)
        return null;
    if (failed.length === 1)
        return `Could not open ${failed[0].name}: ${failed[0].why}.`;
    return `Could not open ${failed.length} of the dropped files: ${failed.map((f) => `${f.name} (${f.why})`).join('; ')}.`;
}
/** Read the files of a drop, each whole: those read, and those that couldn't be, with why (one bad file never loses the others). */
export async function readDropped(files) {
    const got = [];
    const failed = [];
    for (const f of files) {
        try {
            got.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
        }
        catch (err) {
            failed.push({ name: f.name, why: dropFailureReason(err) });
        }
    }
    return { got, failed };
}
/**
 * What the window does with one dropped file: a crystal structure goes to the crystal window, a
 * picture on the drawing, slide or page (not in a cell yet, and not on the drawing hidden behind
 * the SI Project), anything else opens in a tab.
 */
export function fileDropAction(name, picture, where) {
    if (/\.cif$/i.test(name) && where !== 'sheet' && where !== 'document')
        return where === 'si' ? 'not-in-si' : 'crystal';
    if (!picture)
        return 'open';
    if (where === 'sheet')
        return 'no-cell-picture';
    if (where === 'document')
        return 'doc-picture';
    if (where === 'si')
        return 'not-in-si';
    return 'picture';
}
/**
 * Who a paste on the window is for: nobody when it went into a text box or a window, or a part
 * of the page (the SI Project's boxes) pasted it already, or the SI Project is showing (it pastes
 * for itself, never into the drawing behind it); else the spreadsheet, the document or the drawing.
 */
export function pasteTarget(o) {
    if (o.typing || o.inDialog || o.taken || o.si)
        return 'none';
    return o.sheet ? 'sheet' : o.document ? 'document' : 'drawing';
}
/**
 * A paste into a text box of the page (one the window leaves to the box: `pasteTarget` 'none') that
 * the box itself would leave empty, in the Windows app: the clipboard has no plain text, as after a
 * drawing copied here as an object for Word and PowerPoint, which carries its SMILES only as the
 * "SMILES" format (PowerPoint pastes plain text before an object). The window then types the
 * clipboard's SMILES in itself. `types`: the paste event's clipboard types; `plainBox`: an input or
 * text area, which pastes only text, while a rich box keeps a picture that is there ("Files") or
 * any HTML.
 */
export function fieldPasteNeedsText(o) {
    if (!o.native || !o.typing || o.taken || o.types.includes('text/plain'))
        return false;
    return o.plainBox || !o.types.some((t) => t === 'Files' || t === 'text/html');
}
/**
 * A modal window is open (not one shown inside the Settings window's pages): files dropped on the
 * page behind it are neither opened nor placed, as nothing behind a modal window takes a click.
 * The window's own drop boxes have taken theirs before this is asked.
 */
export function modalWindowOpen(root = document) {
    return [...root.querySelectorAll('dialog[open]')].some((d) => !d.classList.contains('embedded') && isModal(d));
}
/** What the window says to files dropped (or dragged) over the page while a modal window is open. */
export const DROP_BEHIND_WINDOW = 'Files aren’t opened while a dialog box is open: close it first, then drop the file again.';
/**
 * A file dragged over the page while a modal window is open, where no drop box in it took the
 * drag (it would have cancelled the event first): the pointer shows that a drop does nothing,
 * not "copy". True when so.
 */
export function refuseDropBehindWindow(e, root = document) {
    if (e.defaultPrevented || !modalWindowOpen(root))
        return false;
    if (e.dataTransfer)
        e.dataTransfer.dropEffect = 'none';
    return true;
}
/** The open modal windows, the one on top last. */
const modalWindows = (root) => [...root.querySelectorAll('dialog[open]')].filter((d) => !d.classList.contains('embedded') && isModal(d));
/**
 * A drag is over the page behind the modal windows, or over a window's backdrop or frame, not
 * over what a window holds (where it may be on its way to a drop box): only then is it told that
 * the page doesn't take files.
 */
export function dragBehindWindow(e, root = document) {
    const t = e.target;
    if (!(t instanceof Node))
        return true;
    return !modalWindows(root).some((d) => d !== t && d.contains(t));
}
const noteTimers = new WeakMap();
/**
 * Say something in the modal window on top, where it can be seen (the window's own message line is
 * under the window's backdrop): a line at the foot of the window, gone after a while.
 */
export function sayInTopWindow(text, root = document, ms = 5000) {
    const d = topModalWindow(root);
    if (d)
        sayInWindow(d, text, ms);
}
/** The modal window on top, if one is open. */
export function topModalWindow(root = document) {
    return modalWindows(root).pop();
}
/** Say something in window `d` (one found by topModalWindow), as sayInTopWindow does. */
export function sayInWindow(d, text, ms = 5000) {
    let note = [...d.children].find((c) => c.classList.contains('window-note'));
    if (!note) {
        note = document.createElement('div');
        note.className = 'window-note';
        note.setAttribute('role', 'status');
        d.append(note);
    }
    note.textContent = text;
    clearTimeout(noteTimers.get(note));
    const n = note;
    noteTimers.set(n, setTimeout(() => n.remove(), ms));
}
/**
 * A window opened with showModal(): modal-guard marks every one (is-modal), and :modal says so where
 * the browser knows it. A tool window opened with show() is not one, even in a browser that doesn't
 * know :modal (as the keeper's modalOpen reads it).
 */
const isModal = (d) => {
    if (d.classList.contains('is-modal'))
        return true;
    try {
        return d.matches(':modal');
    }
    catch {
        return false;
    }
};
/**
 * Where a point of the window is in `el`, measured now (a file dropped before may have opened a tab
 * and moved it), or null when the point is outside it.
 */
export function pointIn(el, at) {
    const r = el.getBoundingClientRect();
    return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom ? { x: at.x - r.left, y: at.y - r.top } : null;
}
/**
 * The files of a drop, one at a time, until a modal window is open: a file opened earlier in the
 * drop may have opened one (a damaged file's question, say), and the files after it wait for no
 * answer: they are left alone, as a drop on a modal window is.
 */
export function* whileNoModalWindow(items, root = document) {
    for (const x of items) {
        if (modalWindowOpen(root))
            return;
        yield x;
    }
}
/**
 * Resolves once no modal window is open (asked every `every` ms): a file the computer asks the app
 * to open (double-clicked, Open With) is opened then, never under a question being asked.
 */
export function afterModalWindows(root = document, every = 250) {
    return new Promise((done) => {
        const look = () => { if (modalWindowOpen(root))
            setTimeout(look, every);
        else
            done(); };
        look();
    });
}
