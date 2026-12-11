// The tab that has the keys and the menus. With a canvas live beside a document, sheet, slides or
// design (split screen), the canvas has them once it was clicked last, though the tab showing
// (Workspace.active) is still the other one; while a structure is drawn for a cell or a document,
// the tab showing keeps them. Save, Close, AutoSave and the canvas-only commands all ask this.

export interface FocusState<T> {
  /** The tab showing (Workspace.active). */
  active: T;
  /** The canvas live beside it in split screen, if any (Workspace.pane). */
  pane: T | null | undefined;
  /** The canvas side of the split screen was clicked last. */
  splitDrawing: boolean;
  /** A structure is being drawn for a cell or a document. */
  cellEdit: boolean;
}

/** The tab Save, Close and AutoSave work on. */
export function focusedTab<T>(s: FocusState<T>): T {
  return s.splitDrawing && s.pane && !s.cellEdit ? s.pane : s.active;
}

/** The tab with the keys is a canvas (a Canvas tab, alone or live beside another tab). */
export function canvasFocused<T extends { mode: string }>(s: FocusState<T>): boolean {
  return focusedTab(s).mode === 'drawing';
}
