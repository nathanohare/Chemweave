// The tab that has the keys and the menus. With a canvas live beside a document, sheet, slides or
// design (split screen), the canvas has them once it was clicked last, though the tab showing
// (Workspace.active) is still the other one; while a structure is drawn for a cell or a document,
// the tab showing keeps them. Save, Close, AutoSave and the canvas-only commands all ask this.
/** The tab Save, Close and AutoSave work on. */
export function focusedTab(s) {
    return s.splitDrawing && s.pane && !s.cellEdit ? s.pane : s.active;
}
/** The tab with the keys is a canvas (a Canvas tab, alone or live beside another tab). */
export function canvasFocused(s) {
    return focusedTab(s).mode === 'drawing';
}
