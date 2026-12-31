// Formula style on the selected SI text (review of F5, F5b-R04): the numbers of CH2Cl2 lowered and
// the charge of PF6- raised, as the other modes do, by wrapping only those characters in <sub> or
// <sup> where they are. Bold, italic and underline round the text stay as they were.

import { chemPieces, type Piece } from '../sheet/cell-text';
import { lookAround } from './si-look';

type Look = Pick<Piece, 'pos' | 'italic'>;

/** Whether an element makes its text a subscript or a superscript: its tag, or the style Chromium writes instead at the end of a paragraph. */
export const raisedBy = (n: HTMLElement): 'sub' | 'sup' | null =>
  n.tagName === 'SUB' || n.style.verticalAlign === 'sub' ? 'sub' : n.tagName === 'SUP' || n.style.verticalAlign === 'super' ? 'sup' : null;

/** Whether an element puts its text in italics, by its tag or its style. */
export const italicBy = (n: HTMLElement): boolean => n.tagName === 'I' || n.tagName === 'EM' || n.style.fontStyle === 'italic';

/** Whether text is lowered or raised by the elements around it (the nearest one that does either). */
export function raisedAt(text: Node): 'sub' | 'sup' | null {
  for (let n = text.parentElement; n; n = n.parentElement) { const pos = raisedBy(n); if (pos) return pos; } // bounded: up to the top of the page
  return null;
}

/** Whether text is in italics by the elements around it (the nearest that says so: one set back to normal inside an <i> isn't). */
export const italicAt = (text: Node): boolean => lookAround(text.parentElement, () => false).italic;

/** Part of a text node; `broken`: a line break stands before it, so it goes on with nothing. */
interface Part { node: Text; from: number; to: number; broken: boolean }
/** The selected part of each text node in `range`, in order. */
function selectedText(range: Range): Part[] {
  const root = range.commonAncestorContainer;
  const doc = root.ownerDocument ?? (root as Document);
  const out: Part[] = [];
  if (root instanceof Text) return [{ node: root, from: range.startOffset, to: range.endOffset, broken: false }];
  let broken = false;
  const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!(n instanceof Text)) { broken ||= n.nodeName === 'BR'; continue; }
    if (!range.intersectsNode(n)) continue;
    const from = n === range.startContainer ? range.startOffset : 0;
    const to = n === range.endContainer ? range.endOffset : n.length;
    if (to > from) { out.push({ node: n, from, to, broken: broken && out.length > 0 }); broken = false; }
  }
  return out;
}

/**
 * Give the text in `range` formula style. Returns false when nothing in it changes (it has no
 * numbers or charges to move, or they are lowered and raised already).
 */
export function formulaStyleRange(range: Range): boolean {
  const parts = selectedText(range);
  const text = parts.map((p) => (p.broken ? '\n' : '') + p.node.data.slice(p.from, p.to)).join('');
  // each character's look, from the same rules as a cell's Chemistry look and typing in a caption
  const looks: Look[] = chemPieces(text).flatMap((p) => Array.from({ length: p.text.length }, () => ({ pos: p.pos, italic: p.italic })));
  let at = 0, changed = false;
  // where the selection starts and ends once the text is rewrapped: a place in a text node, or beside a new piece
  let start: (() => void) | null = null, end: (() => void) | null = null;
  for (const { node, from, to, broken } of parts) {
    if (broken) at++;
    const mine = looks.slice(at, at + to - from);
    at += to - from;
    const doc = node.ownerDocument;
    // (text already lowered or raised stays as it is, and so does text already in italics)
    if (raisedAt(node) || mine.every((l) => l.pos === 'base' && !l.italic)) {
      start ??= () => range.setStart(node, from);
      end = () => range.setEnd(node, to);
      continue;
    }
    const italicAlready = italicAt(node);
    const out = doc.createDocumentFragment();
    if (from) out.append(node.data.slice(0, from));
    for (let i = 0; i < mine.length;) {
      let j = i + 1;
      while (j < mine.length && mine[j].pos === mine[i].pos && !!mine[j].italic === !!mine[i].italic) j++;
      let piece: Node = doc.createTextNode(node.data.slice(from + i, from + j));
      if (mine[i].pos !== 'base') { const w = doc.createElement(mine[i].pos); w.append(piece); piece = w; }
      if (mine[i].italic && !italicAlready) { const w = doc.createElement('i'); w.append(piece); piece = w; }
      out.append(piece);
      const p = piece;
      if (!i) start ??= () => range.setStartBefore(p);
      end = () => range.setEndAfter(p);
      i = j;
    }
    if (to < node.length) out.append(node.data.slice(to));
    node.replaceWith(out);
    changed = true;
  }
  start?.();
  end?.();
  return changed;
}
