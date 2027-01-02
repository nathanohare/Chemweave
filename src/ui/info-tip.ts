// The "i" beside a header or label that holds its help text (UI rule 2, the maintainer 2026-11-02):
// explanations never get a line of their own. Rest the pointer on it (or focus it with Tab) to
// read the tip; click or tap it to pin the tip open, which is how it reads on a touch screen.

import { macKeys } from './mac-keys';
import { keyForWindowOver } from './window-drop';

/** The tip on screen: `pinned` when clicked (stays until a click elsewhere or Escape). */
let open: { icon: HTMLElement; pop: HTMLElement; pinned: boolean } | null = null;
let anchorObserver: MutationObserver | undefined;
let showTimer = 0;
/** The "i" whose tip `showTimer` will show. */
let showing: HTMLElement | null = null;
let hideTimer = 0;

/** How long the pointer rests on an "i" before its tip shows, and lingers after leaving. */
const HOVER_SHOW_MS = 120;
const HOVER_HIDE_MS = 150;

function clearTimers(): void {
  clearTimeout(showTimer);
  clearTimeout(hideTimer);
  showTimer = hideTimer = 0;
  showing = null;
}

/** Whether the "i" is still on screen: not removed, hidden, or inside a panel folded away by CSS. */
// (inert: shut behind the File view; visibility hidden counts too, as on the ribbon behind File)
const anchorShown = (icon: HTMLElement): boolean =>
  icon.isConnected && !icon.closest('[hidden], [inert]')
  && (typeof icon.checkVisibility !== 'function' || icon.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true } as CheckVisibilityOptions));

/**
 * A tip on screen: an "i" tip, or a card shown as one (the Knowledge Base's Sources). A card kept
 * on the page hidden until asked for is not showing.
 */
export const TIP_SHOWING = '.info-pop:not([hidden])';
/**
 * A tip on screen that a click outside closes first: pinned, or a card. One shown by hover or focus
 * (marked `info-hover`) goes by itself, so a click outside it is a click on whatever is there.
 */
export const TIP_HELD = '.info-pop:not([hidden]):not(.info-hover)';
/** Whether a tip is on screen (in `root`, else anywhere on the page). */
export const tipShowing = (root: ParentNode = document): boolean => !!root.querySelector(TIP_SHOWING);
/**
 * Whether something matching `sel` (a tip, unless told otherwise) is in the same window as `el`, or
 * on the page itself when `el` is in no window or null. One left showing in another window, as the
 * Knowledge Base's Sources card, doesn't count: Esc here is not for it.
 */
export function showingBeside(el: Element | null, sel: string = TIP_SHOWING): boolean {
  const win = el?.closest('dialog') ?? null;
  return [...document.querySelectorAll(sel)].some((x) => x.closest('dialog') === win);
}

export function closeTip(): void {
  clearTimers();
  if (!open) return;
  anchorObserver?.disconnect();
  anchorObserver = undefined;
  open.pop.remove();
  open.icon.setAttribute('aria-expanded', 'false');
  open = null;
  document.removeEventListener('pointerdown', outside, true);
  document.removeEventListener('keydown', onKey, true);
}

/** Hide `el`, closing its "i" tip if one is open (a keyboard shortcut can hide it with no click elsewhere). */
export function hideWithTips(el: HTMLElement): void {
  if ((open && el.contains(open.icon)) || (showing && el.contains(showing))) closeTip();
  el.hidden = true;
}

function outside(e: Event): void {
  if (open && !open.pop.contains(e.target as Node) && e.target !== open.icon) closeTip();
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape' && open && !keyForWindowOver(e, open.pop)) {
    // (a tip whose "i" has gone lets the key through to whatever is on screen now)
    if (!anchorShown(open.icon)) { closeTip(); return; }
    e.stopPropagation();
    e.preventDefault();
    closeTip();
  }
}

function placeTip(icon: HTMLElement, pinned: boolean): void {
  closeTip();
  const pop = document.createElement('div');
  pop.className = 'info-pop';
  pop.setAttribute('role', 'tooltip');
  if (!pinned) pop.classList.add('info-hover');
  // (a tip of several lines keeps them)
  if (icon.classList.contains('info-lines')) pop.classList.add('info-lines');
  pop.textContent = macKeys(icon.dataset.tip ?? '');
  // the pointer may move from the "i" onto its tip (to select the words) without it closing
  pop.addEventListener('pointerenter', () => clearTimeout(hideTimer));
  pop.addEventListener('pointerleave', () => hideSoon(icon));
  // inside the open dialog (a modal's top layer hides anything outside it), else on the page
  const host = icon.closest('dialog') ?? document.body;
  host.append(pop);
  const r = icon.getBoundingClientRect();
  const w = Math.min(320, window.innerWidth - 16);
  pop.style.maxWidth = `${w}px`;
  const pr = pop.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - pr.width - 8));
  const below = r.bottom + 6 + pr.height < window.innerHeight;
  pop.style.left = `${left}px`;
  pop.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - 6 - pr.height)}px`;
  icon.setAttribute('aria-expanded', 'true');
  open = { icon, pop, pinned };
  // the tip goes when its "i" does: a section switched, a panel closed or folded, a window closed
  anchorObserver = new MutationObserver(() => { if (!anchorShown(icon)) closeTip(); });
  // (the whole page: a window removed without closing takes its "i" with it)
  anchorObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'class', 'style', 'open'] });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', onKey, true);
}

/** Click, tap, Enter or Space: pin the tip open, or close it if it was already pinned. */
export function toggleTip(icon: HTMLElement): void {
  if (open?.icon === icon) {
    if (open.pinned) closeTip();
    else {
      clearTimers();
      open.pinned = true;
      open.pop.classList.remove('info-hover');
    }
    return;
  }
  placeTip(icon, true);
}

/** Pointer resting on the "i", or Tab onto it: show the tip until the pointer or focus leaves. */
function showSoon(icon: HTMLElement, delay: number): void {
  clearTimeout(hideTimer);
  if (open?.icon === icon) return;
  if (open?.pinned) return; // a pinned tip stays until dismissed
  clearTimeout(showTimer);
  showing = icon;
  showTimer = window.setTimeout(() => {
    if (anchorShown(icon)) placeTip(icon, false);
  }, delay);
}

function hideSoon(icon: HTMLElement): void {
  clearTimeout(showTimer);
  showing = null;
  if (open?.icon !== icon || open.pinned) return;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(closeTip, HOVER_HIDE_MS);
}

/** An "i" whose tip is `text`: hover or focus shows it, a click pins it open. */
export function infoIcon(text: string, className = ''): HTMLElement {
  const i = document.createElement('span');
  i.className = className ? `info-icon ${className}` : 'info-icon';
  i.textContent = 'i';
  // no `title`: the browser's own tooltip would show on top of ours
  i.dataset.tip = text;
  i.tabIndex = 0;
  i.setAttribute('role', 'button');
  i.setAttribute('aria-label', macKeys(text));
  i.setAttribute('aria-expanded', 'false');
  // inside a <label>, a click must not tick the box or move to the field
  i.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleTip(i);
  });
  i.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      toggleTip(i);
    }
  });
  // a mouse or pen resting on it shows the tip; touch goes through the click above
  i.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'touch') showSoon(i, HOVER_SHOW_MS);
  });
  i.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') hideSoon(i);
  });
  // Tab onto it shows the tip (the Tab's keyup lands on the newly focused "i"); plain focus does
  // not, since a window that opens focuses its first control, often the "i" by its title
  i.addEventListener('keyup', (e) => {
    if (e.key === 'Tab') showSoon(i, 0);
  });
  i.addEventListener('blur', () => hideSoon(i));
  return i;
}

/**
 * Make each "i" written as HTML under `root` (a `.info-icon` span with its text in `title`) a full
 * one, as infoIcon makes: hover or focus shows the tip, a click or tap pins it (S61). Its text,
 * extra classes and label are kept; one already made is left as it is.
 */
export function upgradeInfoIcons(root: ParentNode): void {
  for (const raw of root.querySelectorAll<HTMLElement>('.info-icon[title]:not([data-tip])')) {
    const extra = [...raw.classList].filter((c) => c !== 'info-icon').join(' ');
    const i = infoIcon(raw.getAttribute('title') ?? '', extra);
    const label = raw.getAttribute('aria-label');
    if (label) i.setAttribute('aria-label', label);
    raw.replaceWith(i);
  }
}

/** Change what an "i" says (for help that follows a choice). Empty text hides it. */
export function setInfo(icon: HTMLElement, text: string): void {
  icon.dataset.tip = text;
  icon.setAttribute('aria-label', macKeys(text));
  icon.hidden = !text;
  if (open?.icon === icon) open.pop.textContent = macKeys(text);
}

/**
 * Put an "i" holding `text` at the end of `header` (a dialog's title, a section heading or a
 * field's label) and return it. Nothing is added for empty text.
 */
export function addInfo(header: Element | null | undefined, text: string | undefined, className = ''): HTMLElement | null {
  if (!header || !text) return null;
  const i = infoIcon(text, className);
  header.classList.add('has-info');
  // beside the words, before any buttons the header ends with (a close ×)
  const btn = header.querySelector(':scope > button');
  if (btn) header.insertBefore(i, btn);
  else header.append(i);
  return i;
}

/** The title of a dialog (its first h2, else h3): where the dialog's own help goes. */
export function dialogTitle(d: ParentNode): HTMLElement | null {
  return d.querySelector<HTMLElement>('h2') ?? d.querySelector<HTMLElement>('h3');
}

/**
 * Turn a line of help already in the page into an "i" on `header`: the line is hidden (kept, so
 * code that updates it still can) and the "i" reads it each time it is shown.
 */
export function foldIntoInfo(line: Element | null | undefined, header: Element | null | undefined, className = ''): HTMLElement | null {
  if (!(line instanceof HTMLElement) || !header) return null;
  const text = line.textContent?.trim() ?? '';
  const i = addInfo(header, text || ' ', className);
  if (!i) return null;
  line.hidden = true;
  line.classList.add('folded-help');
  const sync = () => setInfo(i, line.textContent?.trim() ?? '');
  new MutationObserver(sync).observe(line, { childList: true, characterData: true, subtree: true });
  sync();
  return i;
}

/**
 * Give every `data-info="…"` element under `root` its "i" (once). Windows written as HTML put
 * their help this way: `<h2 data-info="What this does">Title</h2>`.
 */
export function infoFromAttrs(root: ParentNode): void {
  const all = root instanceof Element && root.matches('[data-info]') ? [root, ...root.querySelectorAll('[data-info]')] : [...root.querySelectorAll('[data-info]')];
  for (const el of all) {
    const text = el.getAttribute('data-info') ?? '';
    const have = [...el.children].find((c) => c.classList.contains('info-icon')) as HTMLElement | undefined;
    if (have) setInfo(have, text);
    else addInfo(el, text);
  }
}

let wrapped = false;

/** Turn `data-info` into "i" tips in every window as it opens (each dialog's show and showModal). */
export function infoTipsOnOpen(): void {
  if (wrapped || typeof HTMLDialogElement === 'undefined') return;
  wrapped = true;
  const proto = HTMLDialogElement.prototype;
  const modal = proto.showModal, show = proto.show;
  proto.showModal = function (this: HTMLDialogElement) {
    infoFromAttrs(this);
    return modal.call(this);
  };
  proto.show = function (this: HTMLDialogElement) {
    infoFromAttrs(this);
    return show.call(this);
  };
}

/** `header` with an "i" holding `text` (for building windows in one expression). */
export function withInfo<T extends Element>(header: T, text: string): T {
  addInfo(header, text);
  return header;
}
