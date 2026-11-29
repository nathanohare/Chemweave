// Where the app reaches the chart pane (ui/chart-editor.ts) without loading it: the pane puts
// itself here once made, by whichever mode opened it first (Document mode loads it with the
// mode; Canvas, Presentation and Design load it on first use). Leaving a tab, slide or file,
// and saving, put its last change on the page through here.

export interface ChartPaneHandle {
  /** Put any change still waiting (the cell being typed in too) onto the page, at full quality. */
  flush(): void;
  /** Close the pane, its last change put on the page first. */
  close(): void;
}

let handle: ChartPaneHandle | null = null;

export function setChartPaneHandle(h: ChartPaneHandle): void { handle = h; }

/** Put the chart pane's waiting change on the page (nothing when it has never been opened). */
export function flushChartPaneNow(): void { handle?.flush(); }

/** Close the chart pane, its last change put on the page first (nothing when it has never been opened). */
export function closeChartPaneNow(): void { handle?.close(); }
