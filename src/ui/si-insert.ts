// Formatted text put over the selection of an SI text box as typing is (one step of the browser's Undo).

/** The text nodes of a box with where each starts in its text. */
function placesIn(box: HTMLElement): { nodes: [Text, number][]; length: number } {
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes: [Text, number][] = [];
  let length = 0;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) { nodes.push([n, length]); length += n.length; }
  return { nodes, length };
}

/**
 * `html` put over the selection in `box`. The browser makes a space beside it a non-breaking one, which
 * would be saved as if it had been typed (400&nbsp;MHz): one that was plain is made plain again.
 */
export function putHtml(box: HTMLElement, html: string): boolean {
  const sel = getSelection();
  if (!sel?.rangeCount) return false;
  const r = sel.getRangeAt(0), upTo = document.createRange();
  upTo.selectNodeContents(box);
  upTo.setEnd(r.startContainer, r.startOffset);
  const text = placesIn(box).nodes.map(([n]) => n.data).join(''), before = upTo.toString().length, after = text.length - before - r.toString().length;
  const isDone = document.execCommand('insertHTML', false, html);
  const { nodes, length } = placesIn(box);
  for (const [at, was] of [[before - 1, text[before - 1]], [length - after, text[text.length - after]]] as const) {
    const n = was === ' ' ? nodes.find(([x, from]) => at >= from && at < from + x.length) : undefined;
    if (n && n[0].data[at - n[1]] === '\u00a0') n[0].replaceData(at - n[1], 1, ' ');
  }
  return isDone;
}
