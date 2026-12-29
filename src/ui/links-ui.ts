// Links on screen: the Insert Link window (Ctrl+K, as in Word, PowerPoint and Excel), following
// a link (Ctrl+click), and the tooltip that says where one goes. Every mode uses the same
// window and the same way of following a link; what "a place in this file" means (a bookmark,
// a slide, a cell) comes from the mode, through the LinkHost the app sets up.

import { radioGroup } from './radio-keys';
import { showDialog } from './dialog-host';
import { addInfo } from './info-tip';
import { baseName, joinPath, sepOf, trimEndSep, windowsPath, networkPath } from '../io/path-name';
import { onAnotherComputer } from '../io/network-place';
import { SHOW_TOOLS, describeLink, doiOf, filePath, joinPlace, keyOfLink, linkKind, normalizeLink, slideOfLink, splitPlace, type LinkKind, type LinkPlace } from '../links';
import { askOpen, shownPath } from './confirm';
import { BLANK_START, INVISIBLE_START, blankEnd } from '../text/invisible';
import { macKeys } from './mac-keys';
import { shownUrl, withoutPassword, withoutPasswords } from '../web-error';

const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export type { LinkPlace } from '../links';

/** What the app does for links: going to places in the file, and opening files. */
export interface LinkHost {
  /** Go to a place in the file being shown; false when it isn't there any more. */
  goTo(place: string): boolean;
  /** The name of a place, for tooltips (Slide 3, Heading "Results"). */
  placeName?(place: string): string | null;
  /** Open a file in this program when it is one it opens; false to leave it to the computer. */
  openHere?(path: string): Promise<boolean>;
  /** The folder of the file being shown, so paths written next to it can be found. */
  folder?(): string | null;
  /** A short message at the bottom of the window. */
  flash(text: string): void;
}

let host: LinkHost = { goTo: () => false, flash: () => {} };

/** What to call a place the window's list doesn't have: a slide or a slide's view by what it was, not its number inside the file. */
function placeLabel(link: string, places: LinkPlace[]): string {
  // (deleted only where the list has the slides: a document's or a spreadsheet's never does)
  if (slideOfLink(link) !== null) return places.some((p) => slideOfLink(p.link) !== null) ? 'A deleted slide' : 'A slide';
  if (keyOfLink(link) !== null) return 'A view on a Canvas slide';
  // (a slide show's own places only where the list has its slides: in a document #grid is a bookmark)
  return (places.some((p) => slideOfLink(p.link) !== null) ? SHOW_TOOLS[link] : undefined) ?? link.slice(1);
}

/** A place's label with where the link goes now said after it (in the label's own parentheses, where it ends in some). */
const hereLabel = (label: string): string => (/ \([^()]*\)$/.test(label) ? `${label.slice(0, -1)}, where it links now)` : `${label} (where it links now)`);

export function setLinkHost(h: LinkHost): void {
  host = h;
}

/** Text for a link's tooltip: where it goes, and how to follow it. */
export function linkTip(link: string, ctrl: boolean): string {
  const where = describeLink(link, (p) => host.placeName?.(p) ?? null);
  return `${where}\n${ctrl ? macKeys('Ctrl+click to follow the link') : 'Click to follow the link'}`;
}

/**
 * A path written relative to the file being shown, made whole, with the folder's own separator.
 * Beside a file in a Windows folder, either slash in the link is a folder break. Beside a file on
 * Mac or Linux a backslash is a letter of a name, so it breaks a folder only when the link itself
 * was written on Windows: it starts with .\ or ..\, or has backslashes and no / at all (a name
 * with both kinds is a Mac name that has a backslash in it). A link `sub\a.cdxml` written on
 * Windows therefore still works when the document is opened on a Mac.
 */
export function wholePath(p: string): string {
  if (/^([a-z]:[\\/]|\\\\|\/)/i.test(p)) return p;
  const dir = host.folder?.();
  if (!dir) return p;
  const sep = sepOf(dir);
  const writtenOnWindows = /^\.{1,2}\\/.test(p) || (p.includes('\\') && !p.includes('/'));
  const rel = p.replace(/^\.[\\/]/, '');
  const whole = windowsPath(dir) || writtenOnWindows ? rel.replace(/[\\/]/g, sep) : rel;
  // (the folder without its closing separator, but a drive's root keeps its own: C:\ + sub, not C: + sub)
  const base = trimEndSep(dir);
  return (/^[A-Za-z]:$/.test(base) ? base + sep : joinPath(base, '')) + whole;
}

/** Whether a file path is, or may be, on another computer: a server's share, written with two slashes or two
 *  backslashes first (also \\?\UNC\ and \\.\), or a Windows NT path (\??\UNC\), with any spaces before it. */
export { networkPath };

/** Follow a link: a web page or DOI in the browser, an e-mail in the mail program, a file, or a place here. */
export async function followLink(given: string): Promise<void> {
  // (read past spaces, control and format characters before it, and any other character that shows
  // as nothing (invisible.ts BLANK_START, the same set a copied link is judged by, own-copy.ts
  // allowedLink), as the link it is: ' ms-msdt:' is still another program's address, ' https://'
  // still a web page; coordinators #808, from #908)
  // (and past those after it, as allowedLink does, but for the variation selector that belongs to the
  // character before it, as in ❤️, and for spaces alone, which can end a file's name)
  // (a place in this file is written #name, never with a space before it: ' #notes.cdxml' is a file)
  const spacedFile = /^[ \u00a0]+#/.test(given.replace(INVISIBLE_START, ''));
  let end = blankEnd(given);
  if (/^[\ufe00-\ufe0f]/.test(given.slice(end))) end++;
  if (!/^ +$/.test(given.slice(end)) || (!spacedFile && linkKind(given.replace(BLANK_START, '')) !== 'file')) given = given.slice(0, end);
  const link = given.replace(BLANK_START, '');
  const kind = spacedFile ? 'file' : linkKind(link);
  if (kind === 'place') {
    if (!host.goTo(link)) host.flash(`The place this link goes to (${describeLink(link, (p) => host.placeName?.(p) ?? null)}) isn't in the file any more.`);
    return;
  }
  if (kind === 'file') {
    // another program's address (ms-msdt:, search-ms: and the like) is not a file: links like
    // these have been used to start programs from a document
    const refuse = () => host.flash(`This link (${withoutPassword(link).slice(0, 80)}) isn't a web page, an email address or a file, so it isn't followed.`);
    if (/^[a-z][a-z0-9+.-]+:/i.test(link) && !/^file:/i.test(link)) { refuse(); return; }
    // (file:ms-msdt:… is ms-msdt:… once read as a path: tested before the document's folder goes in front)
    if (/^[a-z][a-z0-9+.-]+:/i.test(filePath(link).replace(BLANK_START, ''))) { refuse(); return; }
    // (nor a path that is nothing but characters that show as nothing: read as a path it would be
    // the document's own folder)
    if (!filePath(link).replace(BLANK_START, '')) {
      if (link) refuse(); else host.flash('This link is empty, so there is nothing to open.');
      return;
    }
    // (the path as written: a file whose name starts with a space keeps it; only the characters
    // before it that show as nothing and are no space are dropped, invisible.ts INVISIBLE_START)
    // (and without the place in the file, Book2.xlsx#Sheet1!A1: the file is what opens)
    const path = wholePath(filePath(splitPlace(/^[a-z][a-z0-9+.-]+:/i.test(link) ? link : given.replace(INVISIBLE_START, '')).file));
    // (nor once it is read as a path: file:ms-msdt:… is ms-msdt:… by then; a drive letter, C:, is one letter)
    if (/^[a-z][a-z0-9+.-]+:/i.test(path.replace(BLANK_START, ''))) { refuse(); return; }
    // a path on another computer (\\server\share, //server/share) is read from that computer, which
    // asks this one to sign in to it: the person says yes first, before anything is read, here too
    // (a mapped drive or a link to a share too, which only the desktop app can tell)
    const network = networkPath(path) || (isTauri() && await onAnotherComputer(path));
    if (network && !await askOpen('Open This File?', `Open ${shownPath(path)}?\n\nIt is on another computer on the network, and it may open in your computer's default app for this file type. Only open files you trust, from computers you trust.`)) return;
    if (host.openHere && await host.openHere(path).catch(() => false)) return;
    if (!isTauri()) { window.open(/^file:/i.test(link) ? link : `file:///${path.replace(/\\/g, '/')}`, '_blank', 'noopener'); return; }
    // a file could be a program: the person says yes first, as Word asks (once, for a network path)
    if (!network && !await askOpen('Open This File?', `Open ${shownPath(path)}?\n\nIt opens in your computer's default app for this file type. Only open files you trust.`)) return;
    try {
      const { openPath } = await import('@tauri-apps/plugin-opener');
      await openPath(path);
    } catch (e) {
      host.flash(`Couldn't open ${path}: ${e}`);
    }
    return;
  }
  if (isTauri()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(link);
    } catch (e) {
      // (the reason can name the address again)
      host.flash(`Couldn't open ${shownUrl(link)}: ${withoutPasswords(String(e).split(link).join(shownUrl(link)))}`);
    }
  } else window.open(link, '_blank', 'noopener');
}

/** One line of a link's right-click menu. */
export interface LinkMenuLine { label: string; run: () => void; title?: string }

/**
 * A link's right-click menu, the same in every mode (as Word, PowerPoint and Excel have it):
 * Edit Link…, Open Link, Copy Link and Remove Link. `edit` and `remove` are the mode's own (none where the text can't be changed).
 */
export function linkMenuLines(link: string, edit?: () => void, remove?: () => void): LinkMenuLine[] {
  return [
    ...(edit ? [{ label: 'Edit Link…', run: edit }] : []),
    { label: 'Open Link', run: () => void followLink(link), title: macKeys('Or Ctrl+click the link') },
    { label: 'Copy Link', run: () => void navigator.clipboard?.writeText(link).catch(() => {}) },
    ...(remove ? [{ label: 'Remove Link', run: remove }] : []),
  ];
}

// ------------------------------------------------------------------ the window

export interface LinkAsk {
  /** The text the link shows; null when there is no text to change (a sheet's cell with a formula). */
  text: string | null;
  /** The link being changed, if there is one. */
  link?: string;
  /** Places in this file the link can go to (none: no "Place in this file"). */
  places?: LinkPlace[];
  /** What "Place in this file" is called here (Place in this document, Slide in this deck). */
  placeTitle?: string;
  /**
   * A place is the item picked plus something typed (a sheet and a cell, as in Excel's "Type
   * the cell reference"): the box's label, what it starts with, and how the two make the link.
   */
  placeTyped?: { label: string; value: string; make(picked: string, typed: string): string | null };
}

export type LinkAnswer = { link: string; text?: string } | { remove: true };

/** Text decoded from a link's %-escapes, or as it stands when it has a stray % that isn't one. */
function unescaped(text: string): string {
  try { return decodeURIComponent(text); } catch { return text; }
}

/**
 * A mailto: link as the window shows it: the address, the subject, and the other fields (cc, body…)
 * the window has no box for, in their order with the subject's place marked, so OK keeps them.
 */
export function mailFields(link: string): { address: string; subject: string; fields: (string | null)[] } {
  const rest = link.replace(/^mailto:/i, '');
  const q = rest.indexOf('?');
  const address = unescaped(q < 0 ? rest : rest.slice(0, q));
  let subject = '';
  const fields: (string | null)[] = [];
  for (const part of q < 0 ? [] : rest.slice(q + 1).split('&')) {
    if (!part) continue;
    // (null marks where the subject goes)
    if (/^subject=/i.test(part) && !fields.includes(null)) { subject = unescaped(part.slice(8)); fields.push(null); }
    else fields.push(part);
  }
  return { address, subject, fields };
}

/** The mailto: link for an address (already `mailto:…`), the subject typed and the other fields kept. */
export function mailLink(to: string, subject: string, fields: (string | null)[]): string {
  const sub = subject.trim() ? `subject=${encodeURIComponent(subject.trim())}` : '';
  const parts = fields.map((f) => (f === null ? sub : f)).filter(Boolean);
  // (a subject typed where the link had none goes first)
  if (sub && !fields.includes(null)) parts.unshift(sub);
  return parts.length ? `${to}?${parts.join('&')}` : to;
}

/** Email addresses as typed, with commas between them, for a mailto: link; null when one of them isn't an address. */
export function mailList(typed: string): string | null {
  const list = typed.trim().replace(/^mailto:/i, '').split(',').map((a) => a.trim()).filter(Boolean);
  return list.length && list.every((a) => /^[^\s@,;:<>()[\]"\\?#]+@[^\s@,;:<>()[\]"\\?#&]+$/.test(a)) ? list.join(',') : null;
}

const KINDS: { id: LinkKind; label: string }[] = [
  { id: 'web', label: 'Web Page or DOI' },
  { id: 'place', label: 'Place in This File' },
  { id: 'file', label: 'File' },
  { id: 'mail', label: 'Email Address' },
];

/** Pick a file for a file link (the desktop app's Open window). */
async function browse(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const p = await open({ multiple: false, directory: false });
  return typeof p === 'string' ? p : null;
}

/**
 * Insert Link / Edit Link: where the link goes (a web page or DOI, a place in this file, a file,
 * or an e-mail address) and the text it shows. Resolves with the link, with remove for Remove
 * Link, or null when cancelled.
 */
export function askLink(q: LinkAsk): Promise<LinkAnswer | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask link-dialog';
    const form = document.createElement('form');
    // (the window says what is missing itself: the browser refuses several addresses, and can't show
    // its message on a box in a hidden pane)
    form.noValidate = true;
    const h = document.createElement('h2');
    h.textContent = q.link ? 'Edit Link' : 'Insert Link';
    form.append(h);

    const row = (label: string, input: HTMLElement, after?: HTMLElement) => {
      const r = document.createElement('label');
      r.className = 'ask-row';
      const s = document.createElement('span');
      s.textContent = label;
      r.append(s, input);
      if (after) r.append(after);
      return r;
    };
    const textIn = document.createElement('input');
    textIn.value = q.text ?? '';
    textIn.placeholder = 'The link shows its address';
    if (q.text !== null) form.append(row('Text to display', textIn));

    // what kind of place it goes to, as Word's "Link to" buttons
    const places = q.places ?? [];
    const kinds = KINDS.filter((k) => k.id !== 'place' || places.length);
    const bar = document.createElement('div');
    bar.className = 'link-kinds';
    bar.setAttribute('role', 'radiogroup');
    radioGroup(bar);
    bar.setAttribute('aria-label', 'Link to');
    const panes = new Map<LinkKind, HTMLElement>();
    const buttons = new Map<LinkKind, HTMLButtonElement>();
    for (const k of kinds) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = k.id === 'place' && q.placeTitle ? q.placeTitle : k.label;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => show(k.id));
      buttons.set(k.id, b);
      bar.append(b);
    }
    form.append(bar);

    const start = q.link ?? '';
    const startKind: LinkKind = start ? (linkKind(start) === 'doi' ? 'web' : linkKind(start)) : 'web';

    // a web page or a DOI
    const web = document.createElement('div');
    const addr = document.createElement('input');
    addr.placeholder = 'URL or DOI (e.g. 10.1021/acs.orglett.5b00001)';
    addr.value = startKind === 'web' ? (doiOf(start) ?? start) : '';
    const addrRow = row('Address', addr);
    addInfo(addrRow.firstElementChild, 'A DOI links through doi.org, so it finds the paper wherever the journal moves it.');
    web.append(addrRow);
    panes.set('web', web);

    // a place here
    const place = document.createElement('div');
    // a place the list doesn't show (a hidden bookmark Word made, _Ref or _Toc): kept, at the top,
    // so the link still goes there when only its text is changed
    const shownPlaces = startKind === 'place' && start.length > 1 && !places.some((p) => p.link === start) ? [{ link: start, label: hereLabel(placeLabel(start, places)) }, ...places] : places;
    const list = document.createElement('select');
    list.size = Math.min(10, Math.max(4, shownPlaces.length));
    list.className = 'link-places';
    for (const p of shownPlaces) {
      const o = new Option(`${'\u2003'.repeat(p.depth ?? 0)}${p.label}`, p.link, false, !!p.link && p.link === start);
      // a heading of the list (Headings, Bookmarks) can't be picked
      if (!p.link) { o.disabled = true; o.className = 'link-group'; }
      list.add(o);
    }
    if (list.selectedIndex < 0) list.selectedIndex = shownPlaces.findIndex((p) => p.link);
    const typed = document.createElement('input');
    if (q.placeTyped) {
      typed.value = q.placeTyped.value;
      place.append(row(q.placeTyped.label, typed));
    }
    place.append(row('Go to', list));
    panes.set('place', place);

    // a file
    const file = document.createElement('div');
    const pathIn = document.createElement('input');
    pathIn.placeholder = 'C:\\Users\\…\\Spectra\\4a 1H.mnova';
    // (joinPlace: a # in the file's own name stays part of it, one that starts a place in the file stays that)
    const at = splitPlace(start);
    pathIn.value = startKind === 'file' ? joinPlace(filePath(at.file), at.place) : '';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.textContent = 'Browse…';
    pick.hidden = !isTauri();
    pick.addEventListener('click', () => void browse().then((p) => { if (p) { pathIn.value = joinPlace(p, ''); if (!textIn.value) textIn.value = baseName(p); } }));
    const fileRow = row('File', pathIn, pick);
    addInfo(fileRow.firstElementChild, 'Canvases, documents, presentations and spreadsheets open here; other files open in their default program. A relative path is relative to this file.');
    file.append(fileRow);
    panes.set('file', file);

    // an e-mail address
    const mail = document.createElement('div');
    const mailIn = document.createElement('input');
    mailIn.type = 'email';
    mailIn.placeholder = 'name@university.edu';
    const subj = document.createElement('input');
    // the fields the link has besides the address and subject (cc, body…): kept when OK is pressed
    let mailRest: (string | null)[] = [], mailHad = '';
    if (startKind === 'mail') {
      const m = mailFields(start);
      mailIn.value = mailHad = m.address;
      subj.value = m.subject;
      mailRest = m.fields;
    }
    mail.append(row('Email address', mailIn), row('Subject', subj));
    panes.set('mail', mail);

    for (const p of panes.values()) { p.hidden = true; form.append(p); }
    let kind: LinkKind = kinds.some((k) => k.id === startKind) ? startKind : 'web';
    const show = (k: LinkKind) => {
      kind = k;
      for (const [id, p] of panes) p.hidden = id !== k;
      for (const [id, b] of buttons) { b.classList.toggle('on', id === k); b.setAttribute('aria-checked', String(id === k)); }
      const focus = k === 'web' ? addr : k === 'place' ? list : k === 'file' ? pathIn : mailIn;
      setTimeout(() => focus.focus(), 0);
    };

    const note = document.createElement('p');
    note.className = 'ask-help link-error';
    note.hidden = true;
    form.append(note);

    const buttonsRow = document.createElement('p');
    buttonsRow.className = 'ask-buttons';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove Link';
    const spacer = document.createElement('span');
    spacer.className = 'spacer';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    const ok = document.createElement('button');
    ok.type = 'submit';
    ok.className = 'primary';
    ok.textContent = q.link ? 'OK' : 'Insert';
    if (q.link) buttonsRow.append(remove, spacer);
    buttonsRow.append(cancel, ok);
    form.append(buttonsRow);
    d.append(form);

    let finished = false;
    const done = (v: LinkAnswer | null) => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve(v);
    };
    const target = (): string | null => {
      switch (kind) {
        case 'web': return normalizeLink(addr.value, 'web');
        case 'place': return !list.value ? null : q.placeTyped ? q.placeTyped.make(list.value, typed.value) : list.value;
        case 'file': return normalizeLink(pathIn.value, 'file');
        case 'mail': {
          // (addresses a link already had are kept as they are, however they are written)
          const list = mailIn.value.trim() === mailHad.trim() ? mailIn.value : mailList(mailIn.value);
          const to = list && normalizeLink(list, 'mail');
          return to ? mailLink(to, subj.value, mailRest) : null;
        }
        default: return null;
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const link = target();
      if (!link) {
        note.textContent = kind === 'place' ? 'Choose a place for the link to go to.' : kind === 'file' ? 'Type or browse to the file the link opens.' : kind === 'mail' ? 'Type a full email address, such as name@university.edu, with commas between several.' : 'Type the address or DOI the link goes to.';
        note.hidden = false;
        return;
      }
      done(q.text === null ? { link } : { link, text: textIn.value });
    });
    remove.addEventListener('click', () => done({ remove: true }));
    cancel.addEventListener('click', () => done(null));
    d.addEventListener('close', () => done(null));
    // keys typed here are for the window, not the drawing or the text behind it
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    showDialog(d);
    show(kind);
  });
}
