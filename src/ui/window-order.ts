// Windows that stay open beside the work (the Periodic Table, the Knowledge Base, a sheet's tool
// windows, floating boxes) go in front of each other as they are opened or clicked, the newest on
// top. Modal windows are above the page anyway. The ribbon's panel while it lies over the work (59) and
// menus and pop-ups (from 60 up) stay above these.

const WINDOWS = 'dialog, .float-box, .guide-window';
const LOWEST = 45, HIGHEST = 58;

/** The windows brought to the front, the last one in front. */
let order: HTMLElement[] = [];

const isOpen = (w: HTMLElement) => w.isConnected && (w instanceof HTMLDialogElement ? w.open : !w.hidden);

const beside = (w: HTMLElement) => w.matches(WINDOWS) && !w.classList.contains('is-modal') && !w.classList.contains('embedded');

/** Put a window that stays open beside the work in front of the others (each one as it opens, src/ui/window-open.ts). */
export function bringToFront(w: HTMLElement): void {
  if (!beside(w)) return;
  watch();
  if (order[order.length - 1] === w) return;
  // (a window closed gives up its place: it takes the front one when it opens again)
  order = [...order.filter((x) => x !== w && isOpen(x)), w];
  // (with more open than there are places, the ones furthest back share the lowest)
  const over = Math.max(0, order.length - 1 - (HIGHEST - LOWEST));
  order.forEach((x, i) => { x.style.zIndex = String(LOWEST + Math.max(0, i - over)); });
}

let watching = false;

/** From the first such window on, one clicked or given the keys comes to the front. */
function watch(): void {
  if (watching) return;
  watching = true;
  for (const type of ['pointerdown', 'focusin'] as const) {
    document.addEventListener(type, (e) => {
      const w = e.target instanceof Element ? e.target.closest<HTMLElement>(WINDOWS) : null;
      if (w && !w.closest('.is-modal')) bringToFront(w);
    }, true);
  }
}
