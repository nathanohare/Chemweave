// Where the app reaches the chart pane (ui/chart-editor.ts) without loading it: the pane puts
// itself here once made, by whichever mode opened it first (Document mode loads it with the
// mode; Canvas, Presentation and Design load it on first use). Leaving a tab, slide or file,
// and saving, put its last change on the page through here.

export interface ChartPaneHandle {
  /** Put any change still waiting (the cell being typed in too) onto the page, at full quality. */
  flush(): void;
  /** Put any change still waiting onto the page now (a quick picture: it is made at full quality on letting go), before Undo or Redo. */
  settle(): void;
  /** Close the pane, its last change put on the page first. */
  close(): void;
  /** The page changed: close the pane, writing nothing, if its chart is gone from the page. */
  check(): void;
}

let handle: ChartPaneHandle | null = null;

export function setChartPaneHandle(h: ChartPaneHandle): void { handle = h; }

/** Put the chart pane's waiting change on the page (nothing when it has never been opened). */
export function flushChartPaneNow(): void { handle?.flush(); }

/**
 * Put the chart pane's waiting change on the page as its own step of Undo, before Undo or Redo
 * works on the page (nothing when it is closed or has never been opened): otherwise the change
 * lands after the Undo and takes Redo away.
 */
export function settleChartPaneNow(): void { handle?.settle(); }

/** Close the chart pane, its last change put on the page first (nothing when it has never been opened). */
export function closeChartPaneNow(): void { handle?.close(); }

/**
 * The page changed (a Document's text, say): the chart pane closes, writing nothing, if the chart it
 * was editing is gone (nothing when it is closed or has never been opened).
 */
export function checkChartPaneNow(): void { handle?.check(); }
