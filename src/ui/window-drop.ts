// Files dropped and clipboards pasted on the window: what the window's own listeners do with them,
// once the parts of the page that take drops and pastes themselves have had theirs.

import { chordOf } from '../editor/keymap';
import { isTypingField } from '../editor/field-keys';
import { isModal } from './popup-host';

/** Drops whose files a part of the page took (the SI Project's report boxes, manuscript and attachments). */
const taken = new WeakSet<Event>();

/**
 * A drop zone that used the files of this drop says so, so the window doesn't open or place them
 * as well. (Not `preventDefault()` alone: many parts of the page cancel every drop on them, files
 * or not, and the window must still take those files.)
 */
export function markFilesTaken(e: Event): void {
  taken.add(e);
}

/** Did a drop zone take this drop's files? */
export const filesTaken = (e: Event): boolean => taken.has(e);

/** Files that open in a tab of their own, whatever is in them (never placed as a picture). */
const OPENS_AS_FILE = /\.(cdxml|cdx|cds|mol|mdl|rxn|mrv|ket|cml|json|pptx|xlsx|xlsm|xls|ods|docx|csv|tsv|txt|sdf?)$/i;

/** Could this file be placed as a picture (going by its name; its bytes decide after)? */
export const mayBePicture = (name: string): boolean => !OPENS_AS_FILE.test(name);

/**
 * Whether a file dropped from a place on disk opens by that place, unread here, as File ▸ Open opens
 * it: a file that opens in a tab whatever is in it, or one opened only by where it is (`byPath`: an
 * SI project file). Anything else is read first, as it may be a picture to place.
 */
export const dropOpensByPath = (name: string, path: string | undefined, byPath: boolean): boolean => !!path && (!mayBePicture(name) || byPath);

/**
 * Why a dropped file could not be opened, in a few words: the desktop app's message without its own
 * "Could not read <path>: " and with the path itself as "it" (the file's name is said once, by
 * `dropFailureMessage`).
 */
export function dropFailureReason(err: unknown, path?: string): string {
  let why = (err instanceof Error ? err.message : String(err)).trim();
  if (path) {
    const own = `Could not read ${path}: `;
    if (why.startsWith(own)) why = why.slice(own.length);
    else if (why.startsWith(path + ' ')) why = 'it' + why.slice(path.length);
  }
  return why.endsWith('.') ? why.slice(0, -1) : why;
}

/** One message for all the files of a drop that could not be opened (none when there are none). */
export function dropFailureMessage(failed: { name: string; why: string }[]): string | null {
  if (!failed.length) return null;
  if (failed.length === 1) return `Could not open ${failed[0].name}: ${failed[0].why}.`;
  return `Could not open ${failed.length} of the dropped files: ${failed.map((f) => `${f.name} (${f.why})`).join('; ')}.`;
}

/** Read the files of a drop, each whole: those read, and those that couldn't be, with why (one bad file never loses the others). */
export async function readDropped(files: File[]): Promise<{ got: { name: string; bytes: Uint8Array }[]; failed: { name: string; why: string }[] }> {
  const got: { name: string; bytes: Uint8Array }[] = [];
  const failed: { name: string; why: string }[] = [];
  for (const f of files) {
    try { got.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }); }
    catch (err) { failed.push({ name: f.name, why: dropFailureReason(err) }); }
  }
  return { got, failed };
}

/** What shows where a file is dropped. */
export type DropPlace = 'sheet' | 'document' | 'si' | 'drawing';

/**
 * What the window does with one dropped file: a crystal structure goes to the crystal window, a
 * picture on the drawing, slide or page (not in a cell yet, and not on the drawing hidden behind
 * the SI Project), anything else opens in a tab.
 */
export function fileDropAction(name: string, picture: boolean, where: DropPlace): 'crystal' | 'open' | 'picture' | 'doc-picture' | 'no-cell-picture' | 'not-in-si' {
  if (/\.cif$/i.test(name) && where !== 'sheet' && where !== 'document') return where === 'si' ? 'not-in-si' : 'crystal';
  if (!picture) return 'open';
  if (where === 'sheet') return 'no-cell-picture';
  if (where === 'document') return 'doc-picture';
  if (where === 'si') return 'not-in-si';
  return 'picture';
}

/**
 * Who a paste on the window is for: nobody when it went into a text box or a window, or a part
 * of the page (the SI Project's boxes) pasted it already, or the SI Project is showing (it pastes
 * for itself, never into the drawing behind it); else the spreadsheet, the document or the drawing.
 */
export function pasteTarget(o: { typing: boolean; inDialog: boolean; taken: boolean; si: boolean; sheet: boolean; document: boolean }): 'none' | 'sheet' | 'document' | 'drawing' {
  if (o.typing || o.inDialog || o.taken || o.si) return 'none';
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
export function fieldPasteNeedsText(o: { native: boolean; typing: boolean; taken: boolean; plainBox: boolean; types: readonly string[] }): boolean {
  if (!o.native || !o.typing || o.taken || o.types.includes('text/plain')) return false;
  return o.plainBox || !o.types.some((t) => t === 'Files' || t === 'text/html');
}

/**
 * A modal window is open (not one shown inside the Settings window's pages): files dropped on the
 * page behind it are neither opened nor placed, as nothing behind a modal window takes a click.
 * The window's own drop boxes have taken theirs before this is asked.
 */
export function modalWindowOpen(root: ParentNode = document): boolean {
  return [...root.querySelectorAll<HTMLDialogElement>('dialog[open]')].some((d) => !d.classList.contains('embedded') && isModal(d));
}
/** What the window says to files dropped (or dragged) over the page while a modal window is open. */
export const DROP_BEHIND_WINDOW = 'Files aren’t opened while a dialog box is open: close it first, then drop the file again.';
/** Why a dropped picture wasn't placed when another tab was brought forward while it was read (said after the file's name). */
export const DROP_TAB_LEFT = 'another tab came to the front while it was being read, so it wasn’t placed; drop it again';
/** Why a dropped picture wasn't placed when another slide came up while it was read (said after the file's name). */
export const DROP_SLIDE_LEFT = 'another slide came up while it was being read, so it wasn’t placed; drop it again';

/**
 * A file dragged over the page while a modal window is open, where no drop box in it took the
 * drag (it would have cancelled the event first): the pointer shows that a drop does nothing,
 * not "copy". True when so.
 */
export function refuseDropBehindWindow(e: DragEvent, root: ParentNode = document): boolean {
  if (e.defaultPrevented || !modalWindowOpen(root)) return false;
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
  return true;
}

/** The open modal windows, the one on top last. */
const modalWindows = (root: ParentNode): HTMLDialogElement[] =>
  [...root.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => !d.classList.contains('embedded') && isModal(d));

/** A modal question waits for its answer (not a tool's window that stays open beside the page). */
export const questionOpen = (root: ParentNode = document): boolean => modalWindows(root).some((d) => d.classList.contains('ask'));

/**
 * A drag is over the page behind the modal windows, or over a window's backdrop or frame, not
 * over what a window holds (where it may be on its way to a drop box): only then is it told that
 * the page doesn't take files.
 */
export function dragBehindWindow(e: Event, root: ParentNode = document): boolean {
  const t = e.target;
  if (!(t instanceof Node)) return true;
  return !modalWindows(root).some((d) => d !== t && d.contains(t));
}

/**
 * A key pressed (or a paste made) while a modal window is open that went to nothing in it: the
 * button that had the focus was removed or disabled, or a blank part of the window was clicked, so
 * the key goes to the page's body. It must do nothing to the page behind, which takes no clicks
 * then either. A window that doesn't block the page (a floating box, a panel) changes nothing here.
 */
export function keyBehindWindow(e: Event, root: ParentNode = document): boolean {
  const open = modalWindows(root);
  const t = e.target;
  return open.length > 0 && !(t instanceof Node && open.some((d) => d.contains(t)));
}

/**
 * Whether a key is not for the page: it was pressed in a window, in one of `parts` (a selector: a
 * menu, the File page), or behind a modal window. The User Guide and What's New are windows too: what
 * is pasted while one of them has the focus must not go into the drawing or document behind it.
 */
export function keyNotForPage(e: Event, parts = ''): boolean {
  const t = e.target;
  // (the File view covers the page: with nothing focused, as after a click on a blank part of the title bar, the key isn't the page's either)
  if (parts.includes('#backstage') && fileViewOpen()) return true;
  return (t instanceof Element && !!t.closest(parts ? `dialog, .guide-window, ${parts}` : 'dialog, .guide-window')) || keyBehindWindow(e);
}

/** Whether the File view covers the page. */
export function fileViewOpen(): boolean {
  const v = document.getElementById('backstage');
  return !!v && !v.hidden;
}

/**
 * What floats over the page and has the keys while it is worked in: windows (each has the dialog role), the two panes that
 * keep their keys to themselves, note cards, notices, the Find and Replace bar of a document and a slide show. Toolboxes and menus are not among them: they work on the page.
 * tests/window-paste-2767.test.ts asks this of everything the style sheet floats.
 */
export const FLOATING_WINDOW = 'dialog, [role="dialog"], [role="alertdialog"], .smart-pane:not(.docked), .diagram-pane, .sh-note-card, .op-note, .rb-live-palette, .keep-notices, .update-box, .present, .doc-find';

/** Where the person last pressed or put the focus: in which floating window, or null for the page. `press` gave it, `was` is what it replaced. */
interface WorkedIn { win: Element | null; press?: Event; was?: Element | null }
let workedIn: WorkedIn = { win: null };
const floatingOf = (t: EventTarget | null): Element | null => (t instanceof Element ? t.closest(FLOATING_WINDOW) : null);
/** (a press the window canceled, as on a button that leaves the text's selection alone or a title bar dragged, moved nothing) */
const lastWorkedIn = (): Element | null => (workedIn.press?.defaultPrevented ? workedIn.was ?? null : workedIn.win);

/** Keep note of the window last worked in, for `floatingWindowInUse`. */
export function watchFloatingWindows(win: Window = window): () => void {
  // (a menu belongs to what it was opened from, though it stands outside it)
  const ofMenu = (e: Event): boolean => e.target instanceof Element && !floatingOf(e.target) && !!e.target.closest('[role="menu"], .popup-menu');
  // (the page takes some presses for itself, and no mousedown or change of focus follows those)
  const page = (e: Event): void => { if (!floatingOf(e.target) && !ofMenu(e)) workedIn = { win: null }; };
  const pressed = (e: Event): void => { if (!ofMenu(e)) workedIn = { win: floatingOf(e.target), press: e, was: lastWorkedIn() }; };
  const focused = (e: Event): void => { if (!ofMenu(e)) workedIn = { win: floatingOf(e.target) }; };
  win.addEventListener('pointerdown', page, true);
  win.addEventListener('mousedown', pressed, true);
  win.addEventListener('focusin', focused, true);
  return () => {
    win.removeEventListener('pointerdown', page, true);
    win.removeEventListener('mousedown', pressed, true);
    win.removeEventListener('focusin', focused, true);
    workedIn = { win: null };
  };
}

/**
 * The floating window being worked in, if any: the last press or focus was in it, and it still shows. A paste then must not
 * go into the page behind it. Told by that, not by what has the focus or what the paste event was sent to: after a blank
 * part of a window is clicked nothing has the focus, a toolbox leaves the focus where it was, some browsers leave it in a
 * window that has closed, and a browser sends the paste to the text last selected, in whatever window that is.
 * Not a window with a drawing of its own to paste in (Draw…).
 */
export function floatingWindowInUse(): Element | null {
  const w = lastWorkedIn();
  if (!w || !w.isConnected || w.closest('[hidden]') || (w instanceof HTMLDialogElement && !w.open) || w.checkVisibility?.({ visibilityProperty: true }) === false) return null;
  return w.matches('.kb-draw') || w.querySelector('.kb-draw') ? null : w;
}
/** What is said when a paste was made in a floating window that has nothing to paste into. */
export const PASTE_IN_WINDOW = 'Nothing was pasted, because a window has the focus: click where you want to paste, then paste again.';
/** And when a cut was. */
export const CUT_IN_WINDOW = 'Nothing was cut, because a window has the focus: click the page, then cut again.';

/**
 * Whether a key belongs to a modal window over `part` (a menu, a pane's list), not to
 * `part`: one is open that doesn't hold it, or the key was pressed in another one than holds it, or in
 * none (the focus has fallen to the page) while the one on top is another.
 * A menu or pane that listens on the whole page asks this first, so Esc in a window closes that
 * window and not what is under it.
 */
export function keyForWindowOver(e: Event, part: Element, root: ParentNode = document): boolean {
  const open = modalWindows(root);
  if (!open.length) return false;
  // (the innermost, for a window inside another)
  const holding = (n: EventTarget | null) => (n instanceof Node ? open.filter((d) => d.contains(n)).pop() : undefined);
  const own = holding(part), at = holding(e.target) ?? open[open.length - 1];
  return at !== own;
}

/** The keys a browser reloads, prints or saves the page with. */
const PAGE_KEYS = /^(?:(?:Ctrl\+)?(?:Shift\+)?F5|Ctrl\+(?:Shift\+)?[RPS])$/;
const RELOAD_KEYS = /^(?:(?:Ctrl\+)?(?:Shift\+)?F5|Ctrl\+(?:Shift\+)?R)$/;
/**
 * Reload, Print and Save pressed behind a modal window, and Reload while the File view covers the page: the app
 * leaves them alone there, and so must the browser (or the desktop app's web view), which would reload, print or save the page itself.
 */
export function holdPageKeys(e: KeyboardEvent, root: ParentNode = document): void {
  const chord = chordOf(e) ?? '';
  if ((RELOAD_KEYS.test(chord) && fileViewOpen()) || (PAGE_KEYS.test(chord) && keyBehindWindow(e, root))) e.preventDefault();
}

const noteTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
/**
 * Say something in the modal window on top, where it can be seen (the window's own message line is
 * under the window's backdrop): a line at the foot of the window, gone after a while.
 */
export function sayInTopWindow(text: string, root: ParentNode = document, ms = 5000): void {
  const d = topModalWindow(root);
  if (d) sayInWindow(d, text, ms);
}
/** The modal window on top, if one is open. */
export function topModalWindow(root: ParentNode = document): Element | undefined {
  return modalWindows(root).pop();
}
/** Say something in window `d` (one found by topModalWindow), as sayInTopWindow does. */
export function sayInWindow(d: Element, text: string, ms = 5000): void {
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
 * A text box in a window of settings, or one that takes only text (data-paste-text-only), while the
 * drawing copied last here could not be put on the browser's clipboard (`refused`, copyWasRefused):
 * what the clipboard holds is older than that copy, so Ctrl+V leaves the box as it is and `say`
 * says why, as Paste does in the other text boxes. Before the box's own listeners (a grid's or a
 * list's paste of several lines).
 */
export function stopRefusedPaste(refused: () => boolean, say: (text: string) => void, win: Window = window): () => void {
  const stop = (e: Event): void => {
    const field = e.target as HTMLElement | null;
    if (!isTypingField(field) || !field.closest('dialog, [data-paste-text-only]') || !refused()) return;
    e.preventDefault();
    e.stopPropagation();
    say('There is no text to paste: the drawing copied last has none.');
  };
  win.addEventListener('paste', stop, true);
  return () => win.removeEventListener('paste', stop, true);
}

/**
 * Where a point of the window is in `el`, measured now (a file dropped before may have opened a tab
 * and moved it), or null when the point is outside it.
 */
export function pointIn(el: Element, at: { x: number; y: number }): { x: number; y: number } | null {
  const r = el.getBoundingClientRect();
  return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom ? { x: at.x - r.left, y: at.y - r.top } : null;
}

/**
 * The files of a drop, one at a time, until a modal window is open: a file opened earlier in the
 * drop may have opened one (a damaged file's question, say), and the files after it wait for no
 * answer: they are left alone, as a drop on a modal window is.
 */
export function* whileNoModalWindow<T>(items: Iterable<T>, root: ParentNode = document): Generator<T> {
  for (const x of items) {
    if (modalWindowOpen(root)) return;
    yield x;
  }
}

/**
 * Resolves once no modal window is open (asked every `every` ms): a file the computer asks the app
 * to open (double-clicked, Open With) is opened then, never under a question being asked.
 */
export function afterModalWindows(root: ParentNode = document, every = 250): Promise<void> {
  return new Promise((done) => {
    const look = (): void => { if (modalWindowOpen(root)) setTimeout(look, every); else done(); };
    look();
  });
}
