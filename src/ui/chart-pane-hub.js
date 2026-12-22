// Where the app reaches the chart pane (ui/chart-editor.ts) without loading it: the pane puts
// itself here once made, by whichever mode opened it first (Document mode loads it with the
// mode; Canvas, Presentation and Design load it on first use). Leaving a tab, slide or file,
// and saving, put its last change on the page through here.
let handle = null;
export function setChartPaneHandle(h) { handle = h; }
/** Put the chart pane's waiting change on the page (nothing when it has never been opened). */
export function flushChartPaneNow() { handle?.flush(); }
/** Close the chart pane, its last change put on the page first (nothing when it has never been opened). */
export function closeChartPaneNow() { handle?.close(); }
/**
 * The page changed (a Document's text, say): the chart pane closes, writing nothing, if the chart it
 * was editing is gone (nothing when it is closed or has never been opened).
 */
export function checkChartPaneNow() { handle?.check(); }
