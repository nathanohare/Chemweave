// The developer tools' (Inspect Element, Annotate Window, Style Check) own first look at every
// pointer and key event. main.ts imports this module before any other, so its window listeners are
// the first registered and run before every handler the app adds: a click on a tool's own button
// never reaches the app's outside-click closers (which would shut the menu or File page being
// looked at), and a press the tool takes never reaches the drawing.

/** A tool's handler; `inside` is true when the event is on a tool's own card, bar or note. */
export type FirstHandler = (e: Event, inside: boolean) => void;

const POINTER = ['pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'click', 'auxclick', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'dragstart', 'touchstart', 'touchend'] as const;
const KEYS = ['keydown', 'keyup'] as const;

const handlers: FirstHandler[] = [];
const roots = new Set<Element>();
const actions = new WeakMap<Element, () => void>();

/** Run `h` for every pointer and key event before the app sees it; returns a function that stops it. */
export function onFirst(h: FirstHandler): () => void {
  handlers.push(h);
  return () => { const i = handlers.indexOf(h); if (i >= 0) handlers.splice(i, 1); };
}

/** Mark `root` as a tool's own: pointer events on it go no further than the tool. */
export function ownRoot(root: Element): () => void {
  roots.add(root);
  return () => { roots.delete(root); };
}

/** The action a click on `el` (a tool's button, or the "i") runs; the app never sees the click. */
export function onAction(el: Element, run: () => void): void { actions.set(el, run); }

/** A button for a tool's card or bar, whose click runs `run`. */
export function toolButton(cls: string, text: string, title: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = text; b.title = title;
  onAction(b, run);
  return b;
}

function insideRoot(e: Event): boolean {
  const t = e.target;
  if (!(t instanceof Node)) return false;
  for (const r of roots) if (r.contains(t)) return true;
  return false;
}

function actionOf(e: Event): (() => void) | null {
  for (const n of e.composedPath()) {
    if (!(n instanceof Element)) continue;
    const run = actions.get(n);
    if (run) return run;
    if (roots.has(n)) break;
  }
  return null;
}

/** Exported for the tests, which have no window to register on before the app. */
export function dispatchFirst(e: Event): void {
  const isKey = e.type === 'keydown' || e.type === 'keyup';
  const inside = !isKey && insideRoot(e);
  for (const h of handlers.slice()) {
    h(e, inside);
    if (e.cancelBubble) return;
  }
  if (!inside) return;
  // the tool's own control: it works, but the event goes no further, not even to the app's other
  // listeners on the window
  e.stopImmediatePropagation();
  const run = actionOf(e);
  if (!run) return;
  // a press on a button keeps the focus where it was (in a window being looked at, say)
  if (e.type === 'mousedown') e.preventDefault();
  if (e.type === 'click') { e.preventDefault(); run(); }
}

if (typeof window !== 'undefined') {
  // (touch listeners on the window stay passive, so the page scrolls smoothly whether or not a tool
  // is on; the tools stop touches with the pointer events instead)
  for (const t of [...POINTER, ...KEYS]) window.addEventListener(t, dispatchFirst, true);
}
