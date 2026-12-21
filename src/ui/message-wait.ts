// Messages about the library's troubles. One about something nobody asked for just now (the library
// read in the background after a file is opened or saved) never takes the place of the one showing.

/** What a message that something was added to the library adds while it can't be saved (Library.unsavedWhy), or ''. */
export function notSavedYet(why: string): string {
  return why ? ` This is not saved yet. ${why.replace(/\.?$/, '.')}` : '';
}

/**
 * Say `text` with `say` once the message in `box` (shown while it has the class "show") has gone: at
 * once when none shows. Not at all when a message shown meanwhile said it already.
 */
export function sayWhenClear(box: HTMLElement, text: string, say: () => void): void {
  const showing = () => box.classList.contains('show');
  if (!showing()) { say(); return; }
  const says = () => (box.textContent ?? '').includes(text);
  let said = says();
  const watch = new MutationObserver(() => {
    said ||= says();
    if (showing()) return;
    watch.disconnect();
    if (!said) say();
  });
  watch.observe(box, { attributes: true, attributeFilter: ['class'], childList: true });
}
