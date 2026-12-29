/**
 * The photos an SVG picture holds and how finely each is printed. An SVG has no pixels of its own, and its size in them
 * says nothing of how sharp it is; a photo in it has, at the size it is drawn there (its box and every transform round it).
 */
import { fromDataUrl, imageSize } from './images';

type M = [number, number, number, number];

/** The part of a transform that sizes and turns (SVG 1.1, 7.6): moves are left out, as only how large a thing is drawn is asked. */
function sizing(t: string): M {
  let m: M = [1, 0, 0, 1];
  for (const [, name, args] of t.matchAll(/(\w{4,9})\s*\(([^()]*)\)/g)) {
    const n = args.split(/[\s,]+/).filter(Boolean).map(Number), rad = (n[0] ?? 0) * Math.PI / 180;
    const by: M | null = name === 'matrix' ? [n[0], n[1], n[2], n[3]]
      : name === 'scale' ? [n[0], 0, 0, n[1] ?? n[0]]
        : name === 'rotate' ? [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad)]
          : name === 'skewX' ? [1, 0, Math.tan(rad), 1] : name === 'skewY' ? [1, Math.tan(rad), 0, 1] : null;
    if (by) m = times(m, by);
  }
  return m;
}
// duplicate-ok: columns first, as SVG's matrix() writes one
const times = (p: M, q: M): M => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3]];

/** An attribute's value in a start tag, or undefined. */
function attr(tag: string, name: string): string | undefined {
  // (looked for from each place its name stands: a photo's data makes a tag of megabytes)
  for (let at = tag.indexOf(name); at >= 0; at = tag.indexOf(name, at + 1)) { // bounded: by the tag's length
    if (!/[\s:]/.test(tag[at - 1] ?? '') || (tag[at - 1] === ':' && name !== 'href')) continue;
    const eq = /^\s{0,20}=\s{0,20}(["'])/.exec(tag.slice(at + name.length, at + name.length + 50));
    if (!eq) continue;
    const from = at + name.length + eq[0].length, to = tag.indexOf(eq[1], from);
    return to < 0 ? undefined : tag.slice(from, to);
  }
  return undefined;
}

/** A photo this small across or down is a color or a run of shades stretched over a fill, not a photo to be sharp. */
const FILL_PIXELS = 8;

/**
 * The fewest pixels to one of the SVG's own widths any photo in it has (its pixels over the part of the width it is drawn
 * across, the coarser of across and down); 'none' when it holds no photo, null when that can't be told. `size`: the SVG's in pixels, for one without a viewBox.
 */
export function photoPixelsAcross(svg: string, size: { w: number; h: number } | undefined): number | 'none' | null {
  if (!/<(?:\w{1,20}:)?image\b/i.test(svg)) return 'none';
  const round: M[] = [[1, 0, 0, 1]];
  let width = size?.w ?? 0, root = true, least = Infinity, unread = false;
  // (comments and CDATA are stepped over: a picture written in one isn't drawn)
  for (let at = svg.indexOf('<'); at >= 0; at = svg.indexOf('<', at)) { // bounded: `at` moves past each tag
    const close = svg.startsWith('<!--', at) ? '-->' : svg.startsWith('<![CDATA[', at) ? ']]>' : '>';
    const end = svg.indexOf(close, at + 1);
    if (end < 0) break;
    const tag = close === '>' ? svg.slice(at, end + 1) : '';
    at = end + close.length;
    if (tag.startsWith('</')) { if (round.length > 1) round.pop(); continue; }
    const name = /^<(?:[\w-]{1,20}:)?([a-zA-Z]\w{0,40})/.exec(tag)?.[1];
    if (!name) continue;
    const t = attr(tag, 'transform'), m = t ? times(round[round.length - 1], sizing(t)) : round[round.length - 1];
    if (root && name === 'svg') {
      root = false;
      const box = attr(tag, 'viewBox')?.trim().split(/[\s,]+/).map(Number);
      if (box && box[2] > 0) width = box[2];
    }
    if (name.toLowerCase() === 'image') {
      const href = attr(tag, 'href'), w = Number(attr(tag, 'width')?.replace(/px\s*$/, '')), h = Number(attr(tag, 'height')?.replace(/px\s*$/, ''));
      let px: { w: number; h: number } | null = null;
      try { if (href?.startsWith('data:')) { const got = fromDataUrl(href.replace(/&#(?:10|13|xA|xD);|\s+/gi, '')); px = imageSize(got.bytes, got.mime); } } catch { /* unread below */ }
      const across = w * Math.hypot(m[0], m[1]), down = h * Math.hypot(m[2], m[3]);
      const fill = /^data:image\/svg/i.test(href ?? '') || (!!px && Math.min(px.w, px.h) <= FILL_PIXELS);
      if (!fill && (!px || !(across > 0) || !(down > 0) || !(width > 0))) unread = true;
      else if (px && !fill) {
        // (its shape is kept unless it says not: then it is drawn as large as fits, or fills)
        const fit = attr(tag, 'preserveAspectRatio') ?? '', x = px.w / across, y = px.h / down;
        least = Math.min(least, (/none/.test(fit) || /slice/.test(fit) ? Math.min(x, y) : Math.max(x, y)) * width);
      }
    }
    if (!tag.endsWith('/>')) round.push(m);
  }
  return Number.isFinite(least) && least > 0 ? least : unread ? null : 'none';
}
