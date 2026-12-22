// File > Print > Picture Quality and color: the pictures in the pages, each made no larger than the
// chosen dots per inch at the size it prints (a picture with more pixels than that is made
// smaller, which keeps what goes to the printer small; one with fewer is left as it is), and made
// gray for Grayscale and Pure Black and White (as PowerPoint prints pictures in both).
import { recolorMarkup } from '../print-color';
import { fixInk } from './print-ink';
import { popupHost } from './popup-host';
/** Pictures already made: by source, pixel size and color. */
const made = new Map();
const MADE_MAX = 60;
function load(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}
/** The size to remake an nw × nh picture at so it prints at no more than `dpi` where it is drawn; null: as it is. */
export function printedPixels(nw, nh, d, dpi) {
    const w = (d.w / 96) * dpi, h = (d.h / 96) * dpi;
    let kx = w / nw, ky = h / nh;
    // (one stretched has its own scale each way; one keeping its shape has one)
    if (d.fill !== 'stretch')
        kx = ky = d.fill === 'meet' ? Math.min(kx, ky) : Math.max(kx, ky);
    // (within 5% of the size asked for: left as it is)
    kx = kx > 0.95 ? 1 : kx;
    ky = ky > 0.95 ? 1 : ky;
    return kx === 1 && ky === 1 ? null : { w: Math.max(1, Math.round(nw * kx)), h: Math.max(1, Math.round(nh * ky)) };
}
/** The size a picture is drawn at, along its own sides (its box on the screen has them swapped when it is turned). */
function drawnSize(el, page) {
    if (el instanceof SVGImageElement) {
        const m = el.getScreenCTM(), par = el.getAttribute('preserveAspectRatio') ?? '';
        const fill = /none/.test(par) ? 'stretch' : /slice/.test(par) ? 'slice' : 'meet';
        return { w: el.width.baseVal.value * (m ? Math.hypot(m.a, m.b) : 1), h: el.height.baseVal.value * (m ? Math.hypot(m.c, m.d) : 1), fill };
    }
    let w = el.offsetWidth, h = el.offsetHeight;
    const fit = getComputedStyle(el).objectFit;
    for (let p = el; p && p !== page; p = p.parentElement) {
        const t = getComputedStyle(p).transform;
        if (!t || t === 'none')
            continue;
        const m = new DOMMatrix(t);
        w *= Math.hypot(m.a, m.b);
        h *= Math.hypot(m.c, m.d);
    }
    return { w, h, fill: fit === 'contain' || fit === 'scale-down' ? 'meet' : fit === 'cover' || fit === 'none' ? 'slice' : 'stretch' };
}
/** An SVG picture's own markup in gray (pictures print gray in black and white too), still an SVG. */
export function graySvgUrl(src) {
    const m = /^data:image\/svg\+xml([^,]*),/i.exec(src);
    if (!m)
        return src;
    try {
        const body = src.slice(m[0].length);
        const text = /;base64$/i.test(m[1]) ? new TextDecoder().decode(Uint8Array.from(atob(body), (c) => c.charCodeAt(0))) : decodeURIComponent(body);
        return `data:image/svg+xml,${encodeURIComponent(recolorMarkup(text, 'gray'))}`;
    }
    catch {
        return src;
    }
}
/** The picture as it is drawn at no more than the dots per inch, gray when asked; the same source when nothing changes. */
async function remake(src, d, dpi, gray) {
    const img = await load(src);
    if (!img || !img.naturalWidth || !img.naturalHeight)
        return src;
    const to = printedPixels(img.naturalWidth, img.naturalHeight, d, dpi);
    if (!gray && !to)
        return src;
    const cw = to?.w ?? img.naturalWidth, ch = to?.h ?? img.naturalHeight;
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const g = c.getContext('2d');
    if (!g)
        return src;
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
function remakeOnce(src, d, dpi, gray) {
    const key = `${Math.round(d.w)}x${Math.round(d.h)}${d.fill}@${dpi}${gray ? 'g' : ''}|${src}`;
    let p = made.get(key);
    if (!p) {
        if (made.size >= MADE_MAX)
            made.delete(made.keys().next().value);
        p = remake(src, d, dpi, gray).catch(() => src);
        made.set(key, p);
    }
    return p;
}
const hrefOf = (el) => (el instanceof HTMLImageElement ? el.getAttribute('src') : el.getAttribute('href') ?? el.getAttribute('xlink:href'));
/** Lets go of the pictures made (the Print screen closed): they can be large. */
export function forgetPictures() {
    made.clear();
}
/**
 * The pages (each w × h points) with their pictures made for the printer: at most `dpi` dots per
 * inch at the size each one prints, and gray unless printing in color. Pictures from elsewhere
 * than the page itself (not data: or blob: addresses) are left as they are.
 */
export async function picturesForPrint(pages, w, h, dpi, color) {
    const gray = color !== 'color';
    const bw = color === 'bw';
    const touched = (p) => bw || /<(img|image)\b/i.test(p) || (gray && /url\(/i.test(p));
    if (!pages.some(touched))
        return [...pages];
    // laid out off screen at their size, to measure each picture as it prints (1 CSS px = 1/96 in)
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:layout paint';
    popupHost().append(host);
    try {
        const out = [];
        for (const html of pages) {
            if (!touched(html)) {
                out.push(html);
                continue;
            }
            const page = document.createElement('div');
            page.className = 'print-page';
            page.style.cssText = `width:${w}pt;height:${h}pt;position:relative;overflow:hidden;color:#000`;
            page.innerHTML = html;
            host.replaceChildren(page);
            const jobs = [];
            let changed = false;
            for (const el of page.querySelectorAll('img, image')) {
                const src = hrefOf(el);
                if (!src || !/^(data:image\/|blob:)/i.test(src))
                    continue;
                const vector = /^data:image\/svg/i.test(src);
                if (vector && !gray)
                    continue;
                const d = drawnSize(el, page);
                if (!(d.w >= 0.5) || !(d.h >= 0.5))
                    continue;
                jobs.push((vector ? Promise.resolve(graySvgUrl(src)) : remakeOnce(src, d, dpi, gray)).then((got) => {
                    if (got === src)
                        return;
                    changed = true;
                    if (el instanceof HTMLImageElement)
                        el.setAttribute('src', got);
                    else if (el.hasAttribute('href'))
                        el.setAttribute('href', got);
                    else
                        el.setAttribute('xlink:href', got);
                }));
            }
            // (data bars, icons and sparklines are pictures behind their cells)
            if (gray) {
                for (const el of page.querySelectorAll('[style*="url("]')) {
                    const was = el.style.backgroundImage;
                    const now = was.replace(/url\("(data:image\/svg[^"]*)"\)/gi, (_a, u) => `url("${graySvgUrl(u)}")`);
                    if (now !== was) {
                        el.style.backgroundImage = now;
                        changed = true;
                    }
                }
            }
            if (bw && fixInk(page))
                changed = true;
            await Promise.all(jobs);
            out.push(changed ? page.innerHTML : html);
        }
        return out;
    }
    finally {
        host.remove();
    }
}
