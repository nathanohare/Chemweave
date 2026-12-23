// Key names in tool tips and help on a Mac. Texts are written with Windows' names (Ctrl+Z); a Mac's
// keyboard says Cmd, and the app takes Cmd there wherever it takes Ctrl.

export const isMacComputer = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Text that names the Ctrl key, as a Mac reads it. */
export const macKeys = (text: string, mac = isMacComputer): string => (mac ? text.replace(/\bCtrl\+/g, 'Cmd+') : text);

/**
 * On a Mac, put right the tool tips of what the pointer or the focus comes to, and of what holds it,
 * just before the browser shows them: tips are made (and made again) all over the app after it starts.
 */
export function watchMacTips(root: Document | HTMLElement, mac = isMacComputer): void {
  if (!mac) return;
  const fix = (e: Event) => {
    for (let el = e.target instanceof Element ? e.target : null; el; el = el.parentElement) {
      for (const name of ['title', 'aria-label']) {
        const text = el.getAttribute(name);
        if (text?.includes('Ctrl+')) el.setAttribute(name, macKeys(text, true));
      }
    }
  };
  root.addEventListener('pointerover', fix, true);
  root.addEventListener('focusin', fix, true);
}
