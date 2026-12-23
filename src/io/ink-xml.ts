// Ink in Office files (DrawingML): an open line with round ends through the ink's points, as wide as
// the pen and in its color. Word, PowerPoint and Excel show it, select it and recolor it as a line,
// and it is read back here as the same ink. Its points are the path's, so nothing else is kept.

import type { Vec } from '../geom';
import { inkSteps, pagePenField, penOfFileName, type InkLook, type InkPen } from '../design/ink';
import { INK_WIDEST, inkId } from '../design/geo';
import { emuOf } from './ooxml';

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const EMU = 12700;
const emu = (pt: number) => Math.round(pt * EMU);

/** An ink line's outline in its `w` × `h` box (points), as DrawingML. */
export function inkGeomXml(pts: Vec[], w: number, h: number): string {
  const path = inkSteps(pts).map((s) => { const tag = s[0] === 'M' ? 'moveTo' : 'lnTo'; return `<a:${tag}><a:pt x="${emu(s[1] as number)}" y="${emu(s[2] as number)}"/></a:${tag}>`; }).join('');
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${emu(Math.max(w, 0.01))}" h="${emu(Math.max(h, 0.01))}" fill="none">${path}</a:path></a:pathLst></a:custGeom>`;
}

/** An ink line's look, as DrawingML (`color`: the color's own element, given what goes in it). */
export function inkLnXml(width: number, transparency: number, color: (inside: string) => string): string {
  const see = Math.max(0, Math.min(1, transparency));
  return `<a:ln w="${emu(width)}" cap="rnd"><a:solidFill>${color(see ? `<a:alpha val="${Math.round((1 - see) * 100000)}"/>` : '')}</a:solidFill><a:round/></a:ln>`;
}

/** More points than any pen stroke has: a damaged or hostile file's. */
const MOST = 50_000;

const child = (el: Element | null | undefined, name: string): Element | null => {
  for (let c = el?.firstElementChild ?? null; c; c = c.nextElementSibling) if (c.localName === name && c.namespaceURI === A) return c;
  return null;
};

/**
 * A line of ink read back from a shape's properties, `w` × `h` points big as the file has it now, in
 * the thickness and transparency Office gives it now; null for a shape that isn't one. `color` reads
 * the color of a fill's element; `flip`: how the shape was flipped since, which its points then are.
 */
export function readInkXml(name: string, spPr: Element | null, w: number, h: number, color: (fill: Element) => string | null | undefined, flip?: { flipH?: boolean; flipV?: boolean }): { geo: string; look: InkLook; /** The pen it was drawn with, where its look doesn't say it. */ pen?: InkPen } | null {
  const said = penOfFileName(name);
  if (said === null || !(w > 0) || !(h > 0)) return null;
  const list = child(child(spPr, 'custGeom'), 'pathLst'), path = child(list, 'path'), ln = child(spPr, 'ln');
  if (!path || list!.childElementCount !== 1 || !ln || path.childElementCount > MOST) return null;
  const pw = Number(path.getAttribute('w')), ph = Number(path.getAttribute('h'));
  if (!(pw > 0) || !(ph > 0)) return null;
  const pts: Vec[] = [], across = !!flip?.flipH, down = !!flip?.flipV;
  for (let s = path.firstElementChild; s; s = s.nextElementSibling) {
    // (one closed, curved or in parts was changed with Edit Points: a freeform now)
    if (s.localName !== (pts.length ? 'lnTo' : 'moveTo')) return null;
    const p = child(s, 'pt'), x = Number(p?.getAttribute('x') ?? NaN) / pw, y = Number(p?.getAttribute('y') ?? NaN) / ph;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    pts.push({ x: (across ? 1 - x : x) * w, y: (down ? 1 - y : y) * h });
  }
  const fill = child(ln, 'solidFill'), c = fill ? color(fill) : null;
  if (!pts.length || !fill || !c || !/^#[0-9a-f]{6}$/i.test(c)) return null;
  const alpha = child(fill.firstElementChild, 'alpha')?.getAttribute('val');
  const seen = alpha == null ? 1 : Number(alpha.replace('%', '')) / (alpha.endsWith('%') ? 100 : 100000);
  const wide = emuOf(ln.getAttribute('w') ?? 9525) / EMU;
  const width = Math.max(0.1, Math.min(INK_WIDEST, Number.isFinite(wide) && wide > 0 ? wide : 0.75));
  const transparency = Number.isFinite(seen) ? Math.round((1 - Math.max(0, Math.min(1, seen))) * 100) / 100 : 0;
  return { geo: inkId(width, pts, { x1: 0, y1: 0, x2: w, y2: h }), look: { color: c.toLowerCase(), width, transparency }, ...(said ? pagePenField(said, transparency) : {}) };
}
