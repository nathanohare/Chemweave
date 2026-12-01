// The width the two sides of a split screen share: the working area (#work, a grid) less the
// columns that are not theirs. The grid has five columns: the slide list, the page (host), the
// split screen's other side, the chart data pane and the Slide Master panel; with the split
// screen's other side on the left (split-flip) the first two swap. In a narrow window the grid is
// one column and nothing is taken off.

/** The columns of #work as getComputedStyle gives them ("120px 640px 0px 0px 0px"). */
export function gridColumns(template: string): number[] {
  return template.split(' ').map((c) => parseFloat(c) || 0);
}

/** The width left for the two sides, given the widths of the grid's columns. */
export function splitRoomOf(cols: number[], workWidth: number, flip: boolean): number {
  const others = cols.length === 5 ? (flip ? cols[1] : cols[0]) + cols[3] + cols[4] : 0;
  return Math.max(0, workWidth - others);
}
