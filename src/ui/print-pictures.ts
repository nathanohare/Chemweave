// File > Print > Picture Quality and color: the pictures in the pages, each made no larger than the
// chosen dots per inch at the size it prints (a picture with more pixels than that is made
// smaller, which keeps what goes to the printer small; one with fewer is left as it is), and made
// gray for Grayscale and Pure Black and White (as PowerPoint prints pictures in both).

import type { ColorMode } from '../print-job';
import { popupHost } from './popup-host';

/** Pictures already made: by source, pixel size and color. */
const made = new Map<string, Promise<string>>();
const MADE_MAX = 200;

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** The picture at no more than w × h pixels, gray when asked; the same source when nothing changes. */
async function remake(src: string, w: number, h: number, gray: boolean): Promise<string> {
  const img = await load(src);
  if (!img || !img.naturalWidth || !img.naturalHeight) return src;
  const k = Math.min(1, w / img.naturalWidth, h / img.naturalHeight);
  // (within 5% of the size asked for: left as it is)
  if (!gray && k > 0.95) return src;
  const cw = Math.max(1, Math.round(img.naturalWidth * (k > 0.95 ? 1 : k)));
  const ch = Math.max(1, Math.round(img.naturalHeight * (k > 0.95 ? 1 : k)));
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
  return /^data:image\/jpe?g/i.test(src) ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png');
}

function remakeOnce(src: string, w: number, h: number, gray: boolean): Promise<string> {
  const key = `${w}x${h}${gray ? 'g' : ''}|${src}`;
  let p = made.get(key);
  if (!p) {
    if (made.size >= MADE_MAX) made.delete(made.keys().next().value!);
    p = remake(src, w, h, gray).catch(() => src);
    made.set(key, p);
  }
  return p;
}

const hrefOf = (el: Element) => (el instanceof HTMLImageElement ? el.getAttribute('src') : el.getAttribute('href') ?? el.getAttribute('xlink:href'));

/**
 * The pages (each w × h points) with their pictures made for the printer: at most `dpi` dots per
 * inch at the size each one prints, and gray unless printing in color. Pictures from elsewhere
 * than the page itself (not data: or blob: addresses) are left as they are.
 */
export async function picturesForPrint(pages: readonly string[], w: number, h: number, dpi: number, color: ColorMode): Promise<string[]> {
  const gray = color !== 'color';
  if (!pages.some((p) => /<(img|image)\b/i.test(p))) return [...pages];
  // laid out off screen at their size, to measure each picture as it prints (1 CSS px = 1/96 in)
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout paint';
  popupHost().append(host);
  try {
    const out: string[] = [];
    for (const html of pages) {
      if (!/<(img|image)\b/i.test(html)) { out.push(html); continue; }
      const page = document.createElement('div');
      page.className = 'print-page';
      page.style.cssText = `width:${w}pt;height:${h}pt;position:relative;overflow:hidden`;
      page.innerHTML = html;
      host.replaceChildren(page);
      const jobs: Promise<void>[] = [];
      let changed = false;
      for (const el of page.querySelectorAll('img, image')) {
        const src = hrefOf(el);
        if (!src || !/^(data:image\/|blob:)/i.test(src) || /^data:image\/svg/i.test(src)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 0.5 || r.height < 0.5) continue;
        const pw = Math.ceil((r.width / 96) * dpi), ph = Math.ceil((r.height / 96) * dpi);
        jobs.push(remakeOnce(src, pw, ph, gray).then((got) => {
          if (got === src) return;
          changed = true;
          if (el instanceof HTMLImageElement) el.setAttribute('src', got);
          else if (el.hasAttribute('href')) el.setAttribute('href', got);
          else el.setAttribute('xlink:href', got);
        }));
      }
      await Promise.all(jobs);
      out.push(changed ? page.innerHTML : html);
    }
    return out;
  } finally {
    host.remove();
  }
}
