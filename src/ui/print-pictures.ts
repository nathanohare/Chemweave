// File > Print > Picture Quality and color: the pictures in the pages, each made no larger than the
// chosen dots per inch at the size it prints (a picture with more pixels than that is made
// smaller, which keeps what goes to the printer small; one with fewer is left as it is), and made
// gray for Grayscale and Pure Black and White (as PowerPoint prints pictures in both).

import type { ColorMode } from '../print-job';
import { recolorMarkup } from '../print-color';
import { fixInk, type Tone } from './print-ink';
import { popupHost } from './popup-host';

/** Pictures already made: by source, pixel size and color. */
const made = new Map<string, Promise<string>>();
const MADE_MAX = 60;

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** How a picture is drawn: its box in the page (px along its own sides, turned or not), and how it fills it. */
export interface Drawn { w: number; h: number; fill: 'stretch' | 'meet' | 'slice' }

/** The size to remake an nw × nh picture at so it prints at no more than `dpi` where it is drawn; null: as it is. */
export function printedPixels(nw: number, nh: number, d: Drawn, dpi: number): { w: number; h: number } | null {
  const w = (d.w / 96) * dpi, h = (d.h / 96) * dpi;
  let kx = w / nw, ky = h / nh;
  // (one stretched has its own scale each way; one keeping its shape has one)
  if (d.fill !== 'stretch') kx = ky = d.fill === 'meet' ? Math.min(kx, ky) : Math.max(kx, ky);
  // (within 5% of the size asked for: left as it is)
  kx = kx > 0.95 ? 1 : kx;
  ky = ky > 0.95 ? 1 : ky;
  return kx === 1 && ky === 1 ? null : { w: Math.max(1, Math.round(nw * kx)), h: Math.max(1, Math.round(nh * ky)) };
}

/** The size a picture is drawn at, along its own sides (its box on the screen has them swapped when it is turned). */
function drawnSize(el: Element, page: Element): Drawn {
  if (el instanceof SVGImageElement) {
    const m = el.getScreenCTM(), par = el.getAttribute('preserveAspectRatio') ?? '';
    const fill = /none/.test(par) ? 'stretch' : /slice/.test(par) ? 'slice' : 'meet';
    return { w: el.width.baseVal.value * (m ? Math.hypot(m.a, m.b) : 1), h: el.height.baseVal.value * (m ? Math.hypot(m.c, m.d) : 1), fill };
  }
  let w = (el as HTMLElement).offsetWidth, h = (el as HTMLElement).offsetHeight;
  const fit = getComputedStyle(el).objectFit;
  for (let p: Element | null = el; p && p !== page; p = p.parentElement) {
    const t = getComputedStyle(p).transform;
    if (!t || t === 'none') continue;
    const m = new DOMMatrix(t);
    w *= Math.hypot(m.a, m.b);
    h *= Math.hypot(m.c, m.d);
  }
  return { w, h, fill: fit === 'contain' || fit === 'scale-down' ? 'meet' : fit === 'cover' || fit === 'none' ? 'slice' : 'stretch' };
}

/** The attributes of an SVG, and of HTML in one, that hold a picture's address. */
const PICTURE_ATTRS = new Set(['href', 'src', 'poster', 'data']);
/** The attributes that hold a style or a url(...) as one does (a title can have a bracket too, and is words). */
const STYLE_ATTRS = new Set(['style', 'mask', 'filter', 'cursor', 'fill', 'stroke', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end']);
/** Characters of a style's address written as CSS escapes (\3a or \: for a colon; a line broken after a \ goes on). */
const unescapeCss = (s: string): string => (s.includes('\\') ? s.replace(/\\(?:([\da-f]{1,6})\s?|\r\n?|\n|\f|(.))/gisu, (_all, hex?: string, ch?: string) => {
  if (!hex) return ch ?? '';
  const n = parseInt(hex, 16);
  return n && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd';
}) : s);
/** A picture in a style: where it starts and ends, its quote ('' for none), its address, and whether it is in url(...), not a text of image("...") or image-set("..."). */
interface StylePicture { at: number; end: number; quote: string; url: string; inUrl: boolean }
/** The pictures given in a style, url(data:…), image("data:…") or image-set("data:…" 1x). */
function picturesInStyles(svg: string): StylePicture[] {
  const out: StylePicture[] = [];
  const pastSpace = (i: number) => { while (i < svg.length && /\s/.test(svg[i])) i++; return i; };
  const quoteAt = (i: number) => (svg[i] === '"' || svg[i] === "'" ? svg[i] : '');
  const bare = /[^\s"'()<>\\]*(?:\\(?:[\da-f]{1,6}\s?|[^\n])[^\s"'()<>\\]*)*/iy;
  /** Where a text in quotes ends, from after its first one (a quote after a backslash is part of it). */
  const closing = (from: number, quote: string): number => {
    let to = svg.indexOf(quote, from);
    for (; to > 0; to = svg.indexOf(quote, to + 1)) {
      let k = to;
      while (k > from && svg[k - 1] === '\\') k--;
      if (!((to - k) % 2)) break;
    }
    return to;
  };
  const isPicture = (url: string) => unescapeCss(url.slice(0, 80)).trimStart().slice(0, 11).toLowerCase() === 'data:image/';
  /** Reads url(...) from after its bracket: its picture, if it is one, is kept. Where what is read ends. */
  const readUrl = (at: number, open: number): number => {
    let from = pastSpace(open);
    const quote = quoteAt(from);
    from = pastSpace(from + quote.length);
    bare.lastIndex = from;
    const to = quote ? closing(from, quote) : from + bare.exec(svg)![0].length;
    if (to < 0) return from;
    const end = pastSpace(to + quote.length);
    if (svg[end] !== ')') return from;
    if (isPicture(svg.slice(from, from + 80))) out.push({ at, end: end + 1, quote, url: unescapeCss(svg.slice(from, to)), inUrl: true });
    return end + 1;
  };
  /** The url, image or image-set right before a bracket, also in CSS escapes (u\72l), and where it starts. */
  const nameAt = (open: number): { kind: string; at: number } | undefined => {
    const before = svg.slice(Math.max(0, open - 80), open), kind = /(?:url|image-set|image)$/i.exec(unescapeCss(before))?.[0];
    if (!kind) return undefined;
    let k = before.length - kind.length;
    while (k >= 0 && unescapeCss(before.slice(k)) !== kind) k--;
    // (its first letter can be after a backslash of its own)
    return k < 0 ? undefined : { kind: kind.toLowerCase(), at: open - before.length + (before[k - 1] === '\\' && before[k - 2] !== '\\' ? k - 1 : k) };
  };
  // (a name or an apostrophe in a comment is nothing; "/*" in a text or an address starts none)
  const comments = [...svg.matchAll(/"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?|url\([^)\s"'(]*|\/\*[^]*?(?:\*\/|$)/gi)].filter((m) => m[0].startsWith('/*')).map((m) => [m.index, m.index + m[0].length]);
  let past = 0, told = 0;
  for (let open = svg.indexOf('('); open >= 0; open = svg.indexOf('(', open + 1)) {
    while (told < comments.length && comments[told][1] <= open) told++;
    const name = open < past || comments[told]?.[0] < open ? undefined : nameAt(open);
    if (!name) continue;
    let i = open + 1;
    if (name.kind === 'url') { past = readUrl(name.at, i); continue; }
    // (its pictures, each a text or a url(...), up to its last bracket or the end of the style)
    for (let depth = 0; depth >= 0 && i < svg.length && !/[;{}]/.test(svg[i]);) {
      const quote = quoteAt(i);
      if (svg[i] === '\\') i += 2;
      else if (svg.startsWith('/*', i)) { const to = svg.indexOf('*/', i + 2); i = to < 0 ? svg.length : to + 2; }
      // (the end of a text that has the bracket in it, --label: "image("; or "image(" !important or "image(" attr(x), not the start of one)
      else if (quote && /^\s*(?:[;}]|!\s*important|\/\*|(?:attr|counters?|var)\()/i.test(svg.slice(i + 1, i + 24))) break;
      else if (quote) {
        const to = closing(i + quote.length, quote);
        if (to < 0) break;
        const url = svg.slice(pastSpace(i + quote.length), to), end = to + quote.length;
        if (isPicture(url)) out.push({ at: i, end, quote, url: unescapeCss(url).trim(), inUrl: false });
        i = end;
      } else if (svg[i] === '(' && nameAt(i)?.kind === 'url') i = readUrl(nameAt(i)!.at, i + 1);
      else { if (svg[i] === '(') depth++; else if (svg[i] === ')') depth--; i++; }
    }
    past = i;
  }
  return out;
}
/** A style's text with its pictures as `grayOf` gives them. */
async function grayStyle(css: string, grayOf: (url: string) => Promise<string>): Promise<string> {
  let out = '', done = 0;
  for (const { at, end, quote, url, inUrl } of picturesInStyles(css)) {
    // (a quote or bracket in the address would end it early)
    const text = `${quote}${(await grayOf(url)).replace(/['"()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}${quote}`;
    out += `${css.slice(done, at)}${inUrl ? `url(${text})` : text}`;
    done = end;
  }
  return out + css.slice(done);
}

/** An image's srcset with its pictures as `grayOf` gives them: each address up to a space, or to a comma at its end. */
async function graySrcset(set: string, grayOf: (url: string) => Promise<string>): Promise<string> {
  let out = '', done = 0;
  for (const m of set.matchAll(/(^|[\s,])(data:image\/\S*[^\s,])/gi)) {
    out += set.slice(done, m.index) + m[1] + (await grayOf(m[2])).replace(/\s/g, (c) => encodeURIComponent(c));
    done = m.index + m[0].length;
  }
  return out + set.slice(done);
}

/** An SVG picture's own markup in gray (pictures print gray in black and white too), still an SVG; `raster` makes the pictures inside it gray. */
export async function graySvgUrl(src: string, raster: (src: string) => Promise<string> = async (s) => s): Promise<string> {
  const m = /^data:image\/svg\+xml([^,]*),/i.exec(src);
  if (!m) return src;
  try {
    const body = src.slice(m[0].length);
    const text = /;base64$/i.test(m[1]) ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0))) : decodeURIComponent(body);
    let gray = recolorMarkup(text, 'gray', false);
    // (a photo or a bitmap inside it, as a Windows metafile's copy often is, has its colors in its pixels)
    // (read as the browser reads it, so an address written in any way is found, and words that only look like one are left)
    const svg = /data|&#|\\/i.test(gray) ? new DOMParser().parseFromString(gray, 'image/svg+xml') : null;
    if (svg && !svg.querySelector('parsererror')) {
      const inside = new Map<string, Promise<string>>();
      const grayOf = (url: string): Promise<string> => { let got = inside.get(url); if (!got) inside.set(url, (got = /^data:image\/svg/i.test(url) ? graySvgUrl(url, raster) : raster(url))); return got; };
      let changed = false;
      for (const el of svg.querySelectorAll('*')) {
        for (const a of [...el.attributes]) {
          const v = a.value, name = a.localName.toLowerCase();
          const now = PICTURE_ATTRS.has(name) ? (/^\s*data:image\//i.test(v) ? await grayOf(v.trim()) : v) : name === 'srcset' ? await graySrcset(v, grayOf) : STYLE_ATTRS.has(name) && v.includes('(') ? await grayStyle(v, grayOf) : v;
          if (now !== v) { a.value = now; changed = true; }
        }
        if (el.localName === 'style' && el.textContent) { const now = await grayStyle(el.textContent, grayOf); if (now !== el.textContent) { el.textContent = now; changed = true; } }
      }
      if (changed) gray = new XMLSerializer().serializeToString(svg);
    }
    return `data:image/svg+xml,${encodeURIComponent(gray)}`;
  } catch { return src; }
}

/** The picture as it is drawn at no more than the dots per inch, gray when asked; the same source when nothing changes. */
async function remake(src: string, d: Drawn, dpi: number, gray: boolean): Promise<string> {
  const img = await load(src);
  if (!img || !img.naturalWidth || !img.naturalHeight) return src;
  const to = printedPixels(img.naturalWidth, img.naturalHeight, d, dpi);
  if (!gray && !to) return src;
  const cw = to?.w ?? img.naturalWidth, ch = to?.h ?? img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d');
  if (!g) return src;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, cw, ch);
  if (gray) {
    const d = g.getImageData(0, 0, cw, ch);
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      // Rec. 709 luminance (ITU-R BT.709-6), as print-color.ts makes the lines and text gray
      const v = 0.2126 * p[i] + 0.7152 * p[i + 1] + 0.0722 * p[i + 2];
      p[i] = p[i + 1] = p[i + 2] = v;
    }
    g.putImageData(d, 0, 0);
  }
  // a photo stays a JPEG (much smaller); anything else, which may be see-through, a PNG
  const out = /^data:image\/jpe?g/i.test(src) ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
  // (a picture past the largest canvas this browser makes comes out empty: "data:,")
  return out.length > 32 ? out : src;
}

function remakeOnce(src: string, d: Drawn, dpi: number, gray: boolean): Promise<string> {
  const key = `${Math.round(d.w)}x${Math.round(d.h)}${d.fill}@${dpi}${gray ? 'g' : ''}|${src}`;
  let p = made.get(key);
  if (!p) {
    if (made.size >= MADE_MAX) made.delete(made.keys().next().value!);
    p = remake(src, d, dpi, gray).catch(() => src);
    made.set(key, p);
  }
  return p;
}

/** A picture inside an SVG one, in gray with the pixels it has, up to 4096 a side (more than a canvas may hold would leave it in color). */
const grayWhole = (src: string) => remakeOnce(src, { w: 4096, h: 4096, fill: 'meet' }, 96, true);

const hrefOf = (el: Element) => (el instanceof HTMLImageElement ? el.getAttribute('src') : el.getAttribute('href') ?? el.getAttribute('xlink:href'));

/**
 * How dark a picture's pixels (red, green, blue, alpha) are, place by place, for the bonds over it. Dark is where white shows better
 * than black: a relative luminance under 0.179, where both contrast alike with it by the WCAG 2.2 contrast ratio ((1.05) / (L + 0.05) =
 * (L + 0.05) / 0.05), which is a gray of 117 by its sRGB curve.
 */
export function toneCells(rgba: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(rgba.length >> 2);
  for (let i = 0; i < out.length; i++) {
    const p = i * 4;
    // (gray by the time it is printed, by the same weights: remake, above)
    if (rgba[p + 3] >= 128) out[i] = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2] < 117 ? 2 : 1;
  }
  return out;
}

/** A place of a picture is about this many CSS pixels a side, wide enough that a bond over a grainy photo isn't broken up into dots. */
const PLACE = 8;
const tones = new Map<string, Promise<Tone | null>>();

/** How dark a picture is where it is drawn, place by place. */
function toneOf(src: string, d: Drawn): Promise<Tone | null> {
  const cols = Math.min(120, Math.max(1, Math.round(d.w / PLACE))), rows = Math.min(120, Math.max(1, Math.round(d.h / PLACE)));
  const key = `${cols}x${rows}${d.fill}|${src}`;
  let p = tones.get(key);
  if (!p) {
    if (tones.size >= MADE_MAX) tones.delete(tones.keys().next().value!);
    p = load(src).then((img) => {
      if (!img || !img.naturalWidth || !img.naturalHeight) return null;
      const kx = d.w / img.naturalWidth, ky = d.h / img.naturalHeight, k = d.fill === 'meet' ? Math.min(kx, ky) : Math.max(kx, ky);
      const w = d.fill === 'stretch' ? cols : (img.naturalWidth * k * cols) / d.w, h = d.fill === 'stretch' ? rows : (img.naturalHeight * k * rows) / d.h;
      // (four times as large and then halved twice, so each place is the mean of its pixels and not a few of them)
      let from: CanvasImageSource = img, g: CanvasRenderingContext2D | null = null;
      for (const n of [4, 2, 1]) {
        const c = document.createElement('canvas');
        c.width = cols * n;
        c.height = rows * n;
        g = c.getContext('2d');
        if (!g) return null;
        g.imageSmoothingQuality = 'high';
        if (from === img) g.drawImage(img, ((cols - w) / 2) * n, ((rows - h) / 2) * n, w * n, h * n); else g.drawImage(from, 0, 0, cols * n, rows * n);
        from = c;
      }
      return { cols, rows, cells: toneCells(g!.getImageData(0, 0, cols, rows).data) };
    }).catch(() => null);
    tones.set(key, p);
  }
  return p;
}

/** How dark each picture on the page is, once they are made gray: those a bond, an arrow or a symbol may be over. */
async function pageTones(page: HTMLElement): Promise<Map<Element, Tone>> {
  const out = new Map<Element, Tone>();
  if (!page.querySelector('[data-ink]')) return out;
  await Promise.all([...page.querySelectorAll<HTMLElement | SVGElement>('img, image, [style*="url("]')].map(async (el) => {
    const behind = el.matches('img, image') ? null : /url\("(data:image\/svg[^"]*)"\)/i.exec(el.style.backgroundImage)?.[1];
    const src = behind === null ? hrefOf(el) : behind;
    if (!src || !/^(data:image\/|blob:)/i.test(src)) return;
    let d: Drawn, part: { w: number; h: number } | null = null;
    if (behind) {
      // (a data bar, an icon or a sparkline: at its own size, from the cell's corner)
      const img = await load(src), { w, h } = drawnSize(el, page);
      part = { w: (img?.naturalWidth ?? 0) / (el as HTMLElement).offsetWidth, h: (img?.naturalHeight ?? 0) / (el as HTMLElement).offsetHeight };
      d = { w: w * part.w, h: h * part.h, fill: 'stretch' };
    } else d = drawnSize(el, page);
    if (!(d.w >= 0.5) || !(d.h >= 0.5)) return;
    const tone = await toneOf(src, d);
    if (tone) out.set(el, part ? { ...tone, ...part } : tone);
  }));
  return out;
}

/** Lets go of the pictures made (the Print screen closed): they can be large. */
export function forgetPictures(): void {
  made.clear();
  tones.clear();
}

/**
 * The pages (each w × h points) with their pictures made for the printer: at most `dpi` dots per
 * inch at the size each one prints, and gray unless printing in color. Pictures from elsewhere
 * than the page itself (not data: or blob: addresses) are left as they are.
 */
export async function picturesForPrint(pages: readonly string[], w: number, h: number, dpi: number, color: ColorMode): Promise<string[]> {
  const gray = color !== 'color';
  const bw = color === 'bw';
  const touched = (p: string) => bw || /<(img|image)\b/i.test(p) || (gray && /url\(/i.test(p));
  if (!pages.some(touched)) return [...pages];
  // laid out off screen at their size, to measure each picture as it prints (1 CSS px = 1/96 in)
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout paint';
  popupHost().append(host);
  try {
    const out: string[] = [];
    for (const html of pages) {
      if (!touched(html)) { out.push(html); continue; }
      const page = document.createElement('div');
      page.className = 'print-page';
      page.style.cssText = `width:${w}pt;height:${h}pt;position:relative;overflow:hidden;color:#000`;
      page.innerHTML = html;
      host.replaceChildren(page);
      const jobs: Promise<void>[] = [];
      let changed = false;
      for (const el of page.querySelectorAll('img, image')) {
        const src = hrefOf(el);
        if (!src || !/^(data:image\/|blob:)/i.test(src)) continue;
        const vector = /^data:image\/svg/i.test(src);
        if (vector && !gray) continue;
        const d = drawnSize(el, page);
        if (!(d.w >= 0.5) || !(d.h >= 0.5)) continue;
        jobs.push((vector ? graySvgUrl(src, grayWhole) : remakeOnce(src, d, dpi, gray)).then((got) => {
          if (got === src) return;
          changed = true;
          if (el instanceof HTMLImageElement) el.setAttribute('src', got);
          else if (el.hasAttribute('href')) el.setAttribute('href', got);
          else el.setAttribute('xlink:href', got);
        }));
      }
      // (data bars, icons and sparklines are pictures behind their cells)
      if (gray) {
        for (const el of page.querySelectorAll<HTMLElement>('[style*="url("]')) {
          const was = el.style.backgroundImage;
          const urls = [...was.matchAll(/url\("(data:image\/svg[^"]*)"\)/gi)].map((m) => m[1]);
          if (urls.length) jobs.push(Promise.all(urls.map((u) => graySvgUrl(u, grayWhole))).then((got) => {
            let i = 0;
            const now = was.replace(/url\("(data:image\/svg[^"]*)"\)/gi, () => `url("${got[i++]}")`);
            if (now !== was) { el.style.backgroundImage = now; changed = true; }
          }));
        }
      }
      await Promise.all(jobs);
      if (bw && fixInk(page, await pageTones(page))) changed = true;
      out.push(changed ? page.innerHTML : html);
    }
    return out;
  } finally {
    host.remove();
  }
}
