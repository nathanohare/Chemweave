// Formatted text put over the selection of an SI text box as typing is (one step of the browser's Undo).

/** The text nodes of a box with where each starts in its text. */
function placesIn(box: HTMLElement): { nodes: [Text, number][]; length: number } {
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes: [Text, number][] = [];
  let length = 0;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) { nodes.push([n, length]); length += n.length; }
  return { nodes, length };
}

/** One character of a text put in place of another, with the caret or selection where it was (replaceData moves one after it to before it). */
export function putChar(t: Text, i: number, c: string): void {
  const sel = getSelection(), { anchorNode, anchorOffset, focusNode, focusOffset } = sel ?? { anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 };
  t.replaceData(i, 1, c);
  if (sel && anchorNode && focusNode && (anchorNode === t || focusNode === t)) sel.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
}

/**
 * `html` put over the selection in `box`. The browser makes a space beside it, or at its edges, a non-breaking
 * one, which would be saved as if it had been typed (400&nbsp;MHz): one that was plain is made plain again. And one typed
 * right before the selection, which the browser makes plain, is non-breaking again.
 */
export function putHtml(box: HTMLElement, html: string): boolean {
  const sel = getSelection();
  if (!sel?.rangeCount) return document.execCommand('insertHTML', false, html);
  const r = sel.getRangeAt(0), upTo = document.createRange(), put = document.createElement('template');
  upTo.selectNodeContents(box);
  upTo.setEnd(r.startContainer, r.startOffset);
  put.innerHTML = html;
  const hadText = !r.collapsed, text = placesIn(box).nodes.map(([n]) => n.data).join(''), from = upTo.toString().length, added = put.content.textContent ?? '', after = text.slice(from + r.toString().length);
  const isDone = document.execCommand('insertHTML', false, html);
  const { nodes, length } = placesIn(box), end = length - after.length;
  // (each place beside or at an edge of what was put in, with the character there should be)
  for (const [at, was] of [[from - 1, text[from - 1]], [from, added[0]], [end - 1, added[added.length - 1]], [end, after[0]]] as const) {
    // (before a caret, one can be the browser's own, made for a space typed at the end of a line)
    const other = was === ' ' ? '\u00a0' : was === '\u00a0' && at === from - 1 && hadText ? ' ' : '';
    const n = other ? nodes.find(([x, i]) => at >= i && at < i + x.length) : undefined;
    if (n && n[0].data[at - n[1]] === other) putChar(n[0], at - n[1], was);
  }
  return isDone;
}
