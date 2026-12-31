// Key names in tool tips and help on a Mac. Texts are written with Windows' names (Ctrl+Z); a Mac's
// keyboard says Cmd, and the app takes Cmd there wherever it takes Ctrl.

export const isMacComputer = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * "Ctrl+" where a key or what the mouse does follows it (Ctrl+Z, Ctrl+Shift+V, Ctrl+F1, Ctrl+click): not in a file's or
 * a tab's name that has it in it ("Ctrl+Experiment.cdxml", "Notes/Ctrl+C.docx"), which a tool tip shows as it is.
 */
const CTRL_KEY = /(^|[^\w\\.+-])((?:(?:Shift|Alt)\+)*)Ctrl\+(?=(?:(?:Shift|Alt|Cmd|Option|Win)\b|(?:F\d{1,2}|Enter|Return|Tab|Space(?:bar)?|Backspace|Del(?:ete)?|Ins(?:ert)?|Home|End|Esc(?:ape)?|Page ?(?:Up|Down)|Pg ?(?:Up|Dn|Down)|Up|Down|Left|Right|Plus|Minus|arrows?|click(?:ing|s|ed)?|drag(?:ging|s|ged)?|wheel|scroll(?:ing|s)?|[A-Za-z0-9])(?![A-Za-z0-9_-])|[^A-Za-z0-9\s]|$)(?!\.[A-Za-z]))/gi;

/** Text that names the Ctrl key, as a Mac reads it. */
export const macKeys = (text: string, mac = isMacComputer): string => (mac ? text.replace(CTRL_KEY, '$1$2Cmd+') : text);

/**
 * On a Mac, put right the tool tips of what the pointer or the focus comes to, and of what holds it,
 * just before the browser shows them: tips are made (and made again) all over the app after it starts. Not of one
 * marked data-own-names: a file's tab or a recent file, whose name or folder can have "Ctrl+Z" in it.
 */
export function watchMacTips(root: Document | HTMLElement, mac = isMacComputer): void {
  if (!mac) return;
  const fix = (e: Event) => {
    for (let el = e.target instanceof Element ? e.target : null; el; el = el.parentElement) {
      if (el instanceof HTMLElement && el.dataset.ownNames !== undefined) continue;
      for (const name of ['title', 'aria-label']) {
        const text = el.getAttribute(name);
        if (text?.includes('Ctrl+')) el.setAttribute(name, macKeys(text, true));
      }
    }
  };
  root.addEventListener('pointerover', fix, true);
  root.addEventListener('focusin', fix, true);
}
