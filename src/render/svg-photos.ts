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

/** The matrix that undoes this one (not numbers for one that flattens). */
const inverse = ([a, b, c, d]: M): M => { const by = 1 / (a * d - b * c); return [d * by, -b * by, -c * by, a * by]; };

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

/** Where a tag that starts before `i` ends (its ">"), quoted values stepped over whole; -1 when it doesn't. */
export function tagEnd(text: string, i: number): number {
  for (; i < text.length; i++) { // bounded: `i` only moves on through the text
    const c = text[i];
    if (c === '>') return i;
    if (c === '"' || c === "'") { i = text.indexOf(c, i + 1); if (i < 0) return -1; }
  }
  return -1;
}

/** A photo with this few pixels across or down (or this few both ways) is a color or a run of shades stretched over a fill, not a photo to be sharp. */
const STRIP_PIXELS = 2, FILL_PIXELS = 8;
/** Photos drawn by reference (<use>) kept and looked at, at most, in all: past these it isn't said how sharp the picture is. */
const MOST_USES = 20_000;
/** And references that ask for more themselves, one inside another. */
const MOST_USED_DEEP = 20;
/** SVG pictures one inside another. */
const MOST_NESTED = 4;
/** Pixels to a unit of length (CSS Values and Units 4, 6.2). */
const UNIT: Record<string, number> = { '': 1, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16 };
/** And elements one inside another. */
const MOST_DEEP = 1000;
const IMAGE_TAG = /<(?:\w{1,20}:)?image\b/i;
/** What is drawn only where something else asks for it. */
const APART = /^(?:defs|symbol|pattern|clipPath|mask|marker)$/;

/** How finely a photo of these pixels is printed where its box, `w` by `h`, is drawn through `m`: the coarser of across and down. */
function fineness(p: { px: { w: number; h: number }; w: number; h: number; fit: string }, m: M): number {
  let x = p.px.w / p.w, y = p.px.h / p.h;
  // (its shape is kept in its box unless it says not: as large as fits there, or as fills it)
  if (!/none/.test(p.fit)) x = y = /slice/.test(p.fit) ? Math.min(x, y) : Math.max(x, y);
  return Math.min(x / Math.hypot(m[0], m[1]), y / Math.hypot(m[2], m[3]));
}

/**
 * The fewest pixels to one unit any photo in the SVG has, when the whole SVG is drawn `drawn.w` by `drawn.h` units;
 * 'none' when it draws no photo, null when that can't be told. `all` is false when it draws others whose size can't be told. `size`: the SVG's in pixels, for one without a viewBox.
 */
export function photoResolution(svg: string, size: { w: number; h: number } | undefined, drawn: { w: number; h: number }, deep = 0): { least: number; all: boolean } | 'none' | null {
  if (!IMAGE_TAG.test(svg)) return 'none';
  type Photo = Parameters<typeof fineness>[0];
  /** An element still open: its transform with all round it, and, in one drawn by reference, what it holds. */
  interface Open { m: M; round: M; box: { w: number; h: number }; apart: boolean; within?: 'pattern' | 'other'; hidden: boolean; id?: string }
  const top: Open = { m: [1, 0, 0, 1], round: [1, 0, 0, 1], box: { w: NaN, h: NaN }, apart: false, hidden: false };
  const open: Open[] = [top];
  /** The names something in the picture asks for: only their photos are kept, as every group can have a name. */
  const asked = new Set<string>();
  for (const [, , id] of svg.matchAll(/href\s{0,20}=\s{0,20}(["'])\s{0,20}#([^"'\s]{1,200})/g)) asked.add(id);
  /** And those a fill, a mask or a line's end names: url(#a). */
  const filled = new Set<string>();
  for (const [, id] of svg.matchAll(/url\(\s{0,20}(?:["']|&quot;|&apos;)?\s{0,20}#([^"'\s)&]{1,200})/g)) filled.add(id);
  /** The open elements asked for by name, the outermost first. */
  const wanted: Open[] = [];
  /** The photos by the names they, or what holds them, are asked for, each with its size there; and how many there are in all. */
  const named = new Map<string, ({ photo: Photo | null; m: M } | { of: string; size: Size; m: M })[]>();
  /** The width and height a use gives an <svg> it draws, in place of the <svg>'s own (SVG 2, 5.5): 0 when not given. */
  type Size = [number, number];
  /** Each <svg> with a name and a viewBox of its own: its size, and its viewBox. */
  const views = new Map<string, { w: number; h: number; box: { w: number; h: number } }>();
  const kept = { photo: 0, of: 0 };
  /** What some names ask for that there are too many of to keep. */
  const dropped = new Set<string>();
  /** Kept by the names of all that hold it; false: there are too many. */
  const keep = (what: { photo: Photo | null } | { of: string; size: Size }, m: M, by: Open[]): boolean => {
    for (const o of by) {
      if (++kept['of' in what ? 'of' : 'photo'] > MOST_USES) return false;
      const list = named.get(o.id!) ?? [];
      named.set(o.id!, list);
      // (as in there: what is round the element asked for isn't round it where it is used)
      list.push({ ...what, m: times(inverse(o.round), m) });
    }
    return true;
  };
  /** What is drawn by reference: in the picture itself (one that isn't drawn draws nothing), and by a pattern, mask or marker it fills or draws with. */
  const uses: { of: string; size: Size; m: M; pattern: boolean }[] = [];
  let root = true, least = Infinity, unread = false;
  const see = (photo: Photo | null, m: M): void => {
    const f = photo ? fineness(photo, m) : NaN;
    if (f > 0 && Number.isFinite(f)) least = Math.min(least, f); else unread = true;
  };
  // (comments and CDATA are stepped over: a picture written in one isn't drawn)
  for (let at = svg.indexOf('<'); at >= 0; at = svg.indexOf('<', at)) { // bounded: `at` moves past each tag
    const close = svg.startsWith('<!--', at) ? '-->' : svg.startsWith('<![CDATA[', at) ? ']]>' : '';
    const end = close ? svg.indexOf(close, at + 1) : tagEnd(svg, at + 1);
    if (end < 0) break;
    const tag = close ? '' : svg.slice(at, end + 1);
    at = end + (close.length || 1);
    if (tag.startsWith('</')) { if (open.length > 1 && open.pop() === wanted[wanted.length - 1]) wanted.pop(); continue; }
    const name = /^<(?:[\w-]{1,20}:)?([a-zA-Z]\w{0,40})/.exec(tag)?.[1];
    if (!name) continue;
    const up = open[open.length - 1], t = attr(tag, 'transform'), id = attr(tag, 'id');
    // (one sized by a style isn't followed)
    const own: M = /transform\s*:/.test(attr(tag, 'style') ?? '') ? [NaN, 0, 0, NaN] : t ? sizing(t) : [1, 0, 0, 1];
    const it: Open = { m: times(up.m, own), round: up.m, box: up.box, apart: up.apart || APART.test(name), within: up.within ?? (id && (filled.has(id) || asked.has(id)) ? (name === 'pattern' ? 'pattern' : name === 'mask' || name === 'marker' ? 'other' : undefined) : undefined), hidden: up.hidden || attr(tag, 'display') === 'none' || /display\s*:\s*none/.test(attr(tag, 'style') ?? ''), id };
    const length = (which: 'width' | 'height', all: number): number => {
      const v = attr(tag, which)?.trim() ?? '', n = /^\+?(\d{1,12}(?:\.\d{0,20})?|\.\d{1,20})(px|in|cm|mm|q|pt|pc|%)?$/i.exec(v);
      return !v || v === 'auto' ? 0 : !n ? NaN : n[2] === '%' ? (Number(n[1]) / 100) * all : Number(n[1]) * UNIT[(n[2] ?? '').toLowerCase()];
    };
    if (name === 'svg' || name === 'symbol') {
      const b = attr(tag, 'viewBox')?.trim().split(/[\s,]+/).map(Number), box = b && b[2] > 0 && b[3] > 0 ? { w: b[2], h: b[3] } : null;
      if (root && name === 'svg') {
        it.box = box ?? size ?? it.box;
        it.m = [drawn.w / it.box.w, 0, 0, drawn.h / it.box.h];
      } else if (box) {
        // (as large as fits its place, which for a symbol is only known where it is used)
        const w = name === 'svg' ? length('width', up.box.w) || up.box.w : NaN, h = name === 'svg' ? length('height', up.box.h) || up.box.h : NaN, by = Math.min(w / box.w, h / box.h);
        it.m = times(it.m, [by, 0, 0, by]);
        if (name === 'svg' && id && asked.has(id) && !views.has(id)) views.set(id, { w, h, box });
        it.box = box;
      }
      root = false;
    }
    if (name === 'use' && !it.hidden) {
      const of = attr(tag, 'href')?.trim().replace(/^#/, '') ?? '', size: Size = [length('width', it.box.w), length('height', it.box.h)];
      if (!it.apart || it.within) uses.push({ of, size, m: it.m, pattern: it.within === 'pattern' });
      if (!keep({ of, size }, it.m, id && asked.has(id) ? [...wanted, it] : wanted)) dropped.add(of);
    }
    if (name.toLowerCase() === 'image' && !it.hidden) {
      const href = attr(tag, 'href') ?? '';
      let px: { w: number; h: number; own?: { w: number; h: number }; all?: boolean } | null = null, none = false;
      if (/^data:image\/svg/i.test(href)) {
        // (a picture of lines of its own: the photos in it count as one of as many pixels as they give it)
        const inner = deep < MOST_NESTED ? photoInside(href, deep + 1) : null;
        if (inner === 'none') none = true; else px = inner;
        if (px?.all === false && !it.apart) unread = true;
      } else try { if (href.startsWith('data:')) { const got = fromDataUrl(href.replace(/&#(?:10|13|xA|xD);|\s+/gi, '')); px = imageSize(got.bytes, got.mime); } } catch { /* unread below */ }
      if (!none && !(px && !px.own && (Math.min(px.w, px.h) <= STRIP_PIXELS || Math.max(px.w, px.h) <= FILL_PIXELS))) {
        // (a side not given follows from the other, or is the photo's own)
        let w = length('width', it.box.w), h = length('height', it.box.h);
        if (Number.isNaN(w) || Number.isNaN(h)) px = null; else if (px && !w && !h) ({ w, h } = px.own ?? px); else if (px) { w ||= (h * px.w) / px.h; h ||= (w * px.h) / px.w; }
        const photo = px && w > 0 && h > 0 ? { px, w, h, fit: attr(tag, 'preserveAspectRatio') ?? '' } : null;
        if (!it.apart) see(photo, it.m);
        // (told to the person as not known, not worked on without end: a picture made to have millions)
        if (!keep({ photo }, it.m, id && asked.has(id) ? [...wanted, it] : wanted)) return null;
        // (a pattern's photo is drawn by the fills that name it)
        if (it.within === 'pattern') unread = true;
      }
    }
    if (!tag.endsWith('/>')) { open.push(it); if (id && asked.has(id)) wanted.push(it); }
    if (open.length > MOST_DEEP) return null;
  }
  // (what is asked for can ask for more itself; one that asks for itself draws nothing)
  // (which names lead to a photo: the others, a letter used a thousand times, needn't be followed)
  const leads = new Set<string>(), askers = new Map<string, string[]>(), next: string[] = [];
  for (const [id, list] of named) for (const p of list) if ('photo' in p) { if (!leads.has(id)) { leads.add(id); next.push(id); } } else { const l = askers.get(p.of); if (l) l.push(id); else askers.set(p.of, [id]); }
  for (let id = next.pop(); id !== undefined; id = next.pop()) for (const a of askers.get(id) ?? []) if (!leads.has(a)) { leads.add(a); next.push(a); } // bounded: each name is there once
  for (const of of dropped) if (leads.has(of)) return null;
  let looks = 0;
  const draw = (u: { of: string; size: Size; m: M }, inPattern: boolean, round: string[]): boolean => {
    if (!leads.has(u.of) || round.includes(u.of)) return true;
    if (round.length >= MOST_USED_DEEP) return false;
    const v = views.get(u.of), fit = (w: number, h: number) => Math.min(w / v!.box.w, h / v!.box.h);
    const by = v && (u.size[0] || u.size[1]) ? fit(u.size[0] || v.w, u.size[1] || v.h) / fit(v.w, v.h) : 1, m = times(u.m, [by, 0, 0, by]);
    for (const p of named.get(u.of) ?? []) {
      if (++looks > MOST_USES) return false;
      if ('of' in p) { if (!draw({ of: p.of, size: p.size, m: times(m, p.m) }, inPattern, [...round, u.of])) return false; }
      else if (inPattern) unread = true;
      else see(p.photo, times(m, p.m));
    }
    return true;
  };
  for (const u of uses) if (!draw(u, u.pattern, [])) return null;
  return Number.isFinite(least) ? { least, all: !unread } : unread ? null : 'none';
}

/** The photos of an SVG picture inside another as one photo: its own size, and the pixels that its coarsest photo gives all of it. */
function photoInside(href: string, deep: number): { w: number; h: number; own: { w: number; h: number }; all: boolean } | 'none' | null {
  try {
    const got = fromDataUrl(href.replace(/&#(?:10|13|xA|xD);/gi, '')), text = new TextDecoder().decode(got.bytes);
    if (!IMAGE_TAG.test(text)) return 'none';
    const own = imageSize(got.bytes, got.mime);
    if (!own) return null;
    const by = photoResolution(text, own, own, deep);
    return by && by !== 'none' ? { w: own.w * by.least, h: own.h * by.least, own, all: by.all } : by;
  } catch { return null; }
}
