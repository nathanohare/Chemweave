// The slides' view buttons (View ▸ Normal, Outline View, Slide Sorter, Notes Page) show the view
// the tab in front is in: set each time the slides' state is shown, so a tab switch (which puts
// Outline View and Notes Page away) leaves none of them pressed for the view before.

export type SlideView = 'normal' | 'outline' | 'sorter' | 'notes';

const VIEW_OF: Record<string, SlideView> = { 'view-normal': 'normal', 'view-sorter': 'sorter', 'view-outline': 'outline', 'view-notes-page': 'notes' };

/** Press (or check, in a menu) the button of `view` and no other. */
export function showSlideViewButtons(root: ParentNode, view: SlideView): void {
  for (const b of root.querySelectorAll<HTMLElement>('[data-cmd="view-normal"], [data-cmd="view-sorter"], [data-cmd="view-outline"], [data-cmd="view-notes-page"]')) {
    const cmd = b.dataset.cmd ?? '';
    const on = String(VIEW_OF[cmd] === view);
    if (cmd === 'view-normal' || cmd === 'view-sorter') b.setAttribute(b.getAttribute('role') === 'menuitemradio' ? 'aria-checked' : 'aria-pressed', on);
    // the ribbon's buttons (the Document's View menu has an Outline radio item of its own, not this one's)
    else if (!b.hasAttribute('role')) b.setAttribute('aria-pressed', on);
  }
}

/**
 * Whether the drawing editor's keys and pointer stay off when a slide show ends: off behind
 * Slide Sorter and Notes Page (they cover the slide), and on a document, sheet or SI project tab
 * unless a structure is being drawn there (in a cell, a figure or the split's drawing side).
 */
export function editorPausedAfterShow(s: { view: SlideView; mode: string; drawing: boolean }): boolean {
  if (s.drawing) return false;
  if (s.mode === 'sheet' || s.mode === 'document' || s.mode === 'si') return true;
  return s.view === 'sorter' || s.view === 'notes';
}
