// Enhanced Metafile (EMF) pictures, the vector format Word and PowerPoint paste from the
// Windows clipboard. Written from Microsoft's published [MS-EMF] specification: a header,
// then records that set up the page, pens, brushes and fonts, draw paths and text, and end.
//
// Coordinates are kept in hundredths of a point, so the picture is exactly the drawing's size
// (ChemDraw's 14.4 pt bonds come out 14.4 pt long in Word).

import { deflateSync } from 'fflate';
import { inflateCapped } from '../io/inflate-capped';
import { Item, Seg, ImageItem, outlineOfPrevious, parseColor } from './vector';
import { cropFraction } from './crop';
import { maxOf, minOf } from '../io/min-max';

const UNIT = 100; // logical units per point
const DEVICE_MM = 300; // reference device: 300 mm square at 0.1 mm per pixel
const DEVICE_PX = DEVICE_MM * 10;

// record types
const EMR = {
  HEADER: 1, POLYBEZIERTO: 5, SETWINDOWEXTEX: 9, SETWINDOWORGEX: 10, SETVIEWPORTEXTEX: 11, SETVIEWPORTORGEX: 12,
  EOF: 14, SETMAPMODE: 17, SETBKMODE: 18, SETPOLYFILLMODE: 19, SETTEXTALIGN: 22, SETTEXTCOLOR: 24, MOVETOEX: 27,
  SELECTOBJECT: 37, CREATEBRUSHINDIRECT: 39, DELETEOBJECT: 40, LINETO: 54, BEGINPATH: 59, ENDPATH: 60, SETMITERLIMIT: 58,
  CLOSEFIGURE: 61, FILLPATH: 62, STROKEPATH: 64, EXTCREATEFONTINDIRECTW: 82, EXTTEXTOUTW: 84, EXTCREATEPEN: 95,
  INTERSECTCLIPRECT: 30, SELECTCLIPPATH: 67, EXTSELECTCLIPRGN: 75, ALPHABLEND: 114,
} as const;
const NULL_BRUSH = 0x80000005;
const NULL_PEN = 0x80000008;
const SYSTEM_FONT = 0x8000000d;
/** ExtTextOut's option for text that runs right to left (MS-EMF 2.1.11). */
const ETO_RTLREADING = 0x80;

/**
 * The character set a piece's font asks for (LogFont's CharSet, MS-WMF 2.1.1.5 CharacterSet: DEFAULT_CHARSET 1,
 * HEBREW_CHARSET 0xB1, ARABIC_CHARSET 0xB2): Hebrew or Arabic for a piece with those letters, so ETO_RTLREADING,
 * which Windows applies only "if ... a Hebrew or Arabic font is selected into the device context" (ExtTextOutA/W,
 * ETO_RTLREADING, Microsoft Learn), takes effect; the default otherwise.
 */
export function emfCharset(text: string): number {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if ((c >= 0x0590 && c <= 0x05ff) || (c >= 0xfb1d && c <= 0xfb4f)) return 0xb1;
    if ((c >= 0x0600 && c <= 0x06ff) || (c >= 0x0750 && c <= 0x077f) || (c >= 0x08a0 && c <= 0x08ff) || (c >= 0xfb50 && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff)) return 0xb2;
  }
  return 1;
}

/** A growing little-endian byte buffer. */
class Bytes {
  private buf = new Uint8Array(4096);
  private view = new DataView(this.buf.buffer);
  length = 0;
  private room(n: number): void {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }
  u8(v: number): void { this.room(1); this.view.setUint8(this.length, v); this.length += 1; }
  u16(v: number): void { this.room(2); this.view.setUint16(this.length, v, true); this.length += 2; }
  u32(v: number): void { this.room(4); this.view.setUint32(this.length, v >>> 0, true); this.length += 4; }
  i32(v: number): void { this.room(4); this.view.setInt32(this.length, Math.round(v), true); this.length += 4; }
  f32(v: number): void { this.room(4); this.view.setFloat32(this.length, v, true); this.length += 4; }
  setU32(at: number, v: number): void { this.view.setUint32(at, v >>> 0, true); }
  setI32(at: number, v: number): void { this.view.setInt32(at, Math.round(v), true); }
  /** UTF-16 text padded with zeros to `chars` characters. */
  utf16(s: string, chars: number): void { for (let i = 0; i < chars; i++) this.u16(i < s.length ? s.charCodeAt(i) : 0); }
  raw(b: Uint8Array): void { this.room(b.length); this.buf.set(b, this.length); this.length += b.length; }
  pad4(): void { while (this.length % 4) this.u8(0); }
  bytes(): Uint8Array { return this.buf.slice(0, this.length); }
}

export interface EmfBox { x1: number; y1: number; x2: number; y2: number }

/** A picture's pixels: red, green, blue and alpha (not premultiplied), top row first. */
export interface EmfPixels { w: number; h: number; rgba: Uint8Array | Uint8ClampedArray; /** Made smaller than the picture's own pixels (imagePixels). */ reduced?: boolean; /** Only the part of the picture asked for, not all of it (ReadPixels). */ part?: boolean }

/**
 * Reads a picture's pixels (imagePixels in the app), or, asked with a crop, those of the part the crop
 * leaves (`part` in what comes back; a reader that can't read a part gives the whole picture again).
 */
export type ReadPixels = (src: string, part?: { l: number; t: number; r: number; b: number }) => Promise<EmfPixels | null>;

/**
 * Turn recorded drawing items into an EMF file. `box` is the picture area in points. Pictures
 * are drawn as `pictures` places them (itemsToEmfWithPictures reads their pixels); without it,
 * or for a picture it has nothing for, they are left out.
 */
export function itemsToEmf(items: Item[], box: EmfBox, pictures?: (it: ImageItem) => PlacedPicture | null | undefined): Uint8Array {
  const out = new Bytes();
  const W = Math.max(1, box.x2 - box.x1), H = Math.max(1, box.y2 - box.y1);
  const X = (x: number) => (x - box.x1) * UNIT;
  const Y = (y: number) => (y - box.y1) * UNIT;
  let records = 0;
  let start = 0;
  const begin = (type: number) => { start = out.length; out.u32(type); out.u32(0); records++; };
  const end = () => { out.pad4(); out.setU32(start + 4, out.length - start); };
  const rec = (type: number, ...vals: number[]) => { begin(type); for (const v of vals) out.i32(v); end(); };

  // ---- header (filled in at the end with the size and record count)
  const mmW = (W * 25.4) / 72, mmH = (H * 25.4) / 72;
  begin(EMR.HEADER);
  out.i32(0); out.i32(0); out.i32(Math.ceil(mmW * 10) - 1); out.i32(Math.ceil(mmH * 10) - 1); // bounds, device pixels
  out.i32(0); out.i32(0); out.i32(Math.round(mmW * 100)); out.i32(Math.round(mmH * 100)); // frame, 0.01 mm
  out.u32(0x464d4520); // " EMF"
  out.u32(0x00010000);
  const bytesAt = out.length; out.u32(0);
  const recordsAt = out.length; out.u32(0);
  out.u16(7); // handles: 0 plus two pens, two brushes, two fonts
  out.u16(0);
  out.u32(0); out.u32(0); // no description
  out.u32(0); // no palette
  out.i32(DEVICE_PX); out.i32(DEVICE_PX); // reference device in pixels
  out.i32(DEVICE_MM); out.i32(DEVICE_MM); // and in millimetres
  out.u32(0); out.u32(0); out.u32(0); // no pixel format, not OpenGL
  out.i32(DEVICE_MM * 1000); out.i32(DEVICE_MM * 1000); // device size in micrometres
  end();

  // ---- page: hundredths of a point mapped onto the picture's real size
  rec(EMR.SETMAPMODE, 8); // MM_ANISOTROPIC
  rec(EMR.SETWINDOWORGEX, 0, 0);
  rec(EMR.SETWINDOWEXTEX, Math.round(W * UNIT), Math.round(H * UNIT));
  rec(EMR.SETVIEWPORTORGEX, 0, 0);
  rec(EMR.SETVIEWPORTEXTEX, Math.round(mmW * 10), Math.round(mmH * 10));
  rec(EMR.SETBKMODE, 1); // transparent text background
  rec(EMR.SETPOLYFILLMODE, 2); // non-zero winding, as on screen
  rec(EMR.SETTEXTALIGN, 24); // x, y is the start of the baseline

  // ---- pens, brushes and fonts, each created when it changes (two slots so the old one can be deleted)
  const slots = { pen: [1, 2], brush: [3, 4], font: [5, 6] };
  const cur: Record<'pen' | 'brush' | 'font', { key: string; slot: number } | null> = { pen: null, brush: null, font: null };
  const use = (kind: 'pen' | 'brush' | 'font', key: string, create: (slot: number) => void) => {
    const c = cur[kind];
    if (c && c.key === key) return;
    const slot = c && c.slot === slots[kind][0] ? slots[kind][1] : slots[kind][0];
    create(slot);
    rec(EMR.SELECTOBJECT, slot);
    if (c && c.slot > 0) rec(EMR.DELETEOBJECT, c.slot);
    cur[kind] = { key, slot };
  };
  const stock = (kind: 'pen' | 'brush', obj: number) => {
    const c = cur[kind];
    if (c && c.key === 'none') return;
    begin(EMR.SELECTOBJECT); out.u32(obj); end();
    if (c && c.slot > 0) rec(EMR.DELETEOBJECT, c.slot);
    cur[kind] = { key: 'none', slot: -1 };
  };
  let textColor = -1;

  const path = (segs: Seg[]) => {
    rec(EMR.BEGINPATH);
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.k === 'M') rec(EMR.MOVETOEX, X(s.x), Y(s.y));
      else if (s.k === 'L') rec(EMR.LINETO, X(s.x), Y(s.y));
      else if (s.k === 'Z') rec(EMR.CLOSEFIGURE);
      else {
        // runs of curves go in one record
        const run: Extract<Seg, { k: 'C' }>[] = [];
        while (i < segs.length && segs[i].k === 'C') run.push(segs[i++] as Extract<Seg, { k: 'C' }>);
        i--;
        begin(EMR.POLYBEZIERTO);
        const pts = run.flatMap((c) => [[X(c.x1), Y(c.y1)], [X(c.x2), Y(c.y2)], [X(c.x), Y(c.y)]]);
        // (a map's outline can be one curve of tens of thousands of pieces: no list of them as arguments)
        out.i32(minOf(pts.map((p) => p[0]))); out.i32(minOf(pts.map((p) => p[1])));
        out.i32(maxOf(pts.map((p) => p[0]))); out.i32(maxOf(pts.map((p) => p[1])));
        out.u32(pts.length);
        for (const [x, y] of pts) { out.i32(x); out.i32(y); }
        end();
      }
    }
    rec(EMR.ENDPATH);
  };
  const bounds = () => { out.i32(0); out.i32(0); out.i32(Math.round(W * UNIT)); out.i32(Math.round(H * UNIT)); };

  // what is drawn is cut off by its item's rectangle (a table row of exact height): the clip is
  // set back to none (an empty region, RGN_COPY), then cut to the rectangle (or its turned corners), whenever it changes
  let clipKey = '';
  const clipTo = (c: Item['clip']) => {
    const key = c ? `${c.x1},${c.y1},${c.x2},${c.y2}${c.turned ? `,${c.turned.map((p) => `${p.x},${p.y}`).join()}` : ''}` : '';
    if (key === clipKey) return;
    if (clipKey) rec(EMR.EXTSELECTCLIPRGN, 0, 5);
    if (c?.turned) {
      // (a box turned by an angle: its corners as a path, RGN_AND)
      path([...c.turned.map((p, i): Seg => ({ k: i ? 'L' : 'M', x: p.x, y: p.y })), { k: 'Z' }]);
      rec(EMR.SELECTCLIPPATH, 1);
    } else if (c) rec(EMR.INTERSECTCLIPRECT, X(c.x1), Y(c.y1), X(c.x2), Y(c.y2));
    clipKey = key;
  };

  const pen = (c: number, w: number, cap: number, join: number) => use('pen', `p${c}/${w}/${cap}/${join}`, (slot) => {
    begin(EMR.EXTCREATEPEN);
    out.u32(slot); out.u32(0); out.u32(0); out.u32(0); out.u32(0); // no bitmap
    out.u32(0x00010000 | cap | join); // geometric solid pen
    out.u32(w);
    out.u32(0); out.u32(c); out.u32(0); // solid brush of this colour
    out.u32(0); // no dash pattern (dashes are already cut into pieces)
    end();
  });

  // a picture as a 32-bit bitmap with its see-through parts, drawn by EMR_ALPHABLEND ([MS-EMF]
  // 2.3.1.1: AlphaFormat AC_SRC_ALPHA, so the colours are premultiplied by their alpha)
  const image = (pic: PlacedPicture) => {
    const { w, h, rgba } = pic.pixels;
    const bmiSize = 40, bitsSize = w * h * 4, fixed = 108;
    const dx = X(pic.x), dy = Y(pic.y), dw = Math.max(1, Math.round(pic.w * UNIT)), dh = Math.max(1, Math.round(pic.h * UNIT));
    begin(EMR.ALPHABLEND);
    out.i32(dx); out.i32(dy); out.i32(dx + dw); out.i32(dy + dh); // bounds
    out.i32(dx); out.i32(dy); out.i32(dw); out.i32(dh); // destination
    out.u8(0); out.u8(0); out.u8(255); out.u8(1); // BLENDFUNCTION: AC_SRC_OVER, no flags, opaque as a whole, AC_SRC_ALPHA
    out.i32(0); out.i32(0); // source corner
    out.f32(1); out.f32(0); out.f32(0); out.f32(1); out.f32(0); out.f32(0); // source transform: none
    out.u32(0); // background colour
    out.u32(0); // DIB_RGB_COLORS
    out.u32(fixed); out.u32(bmiSize); out.u32(fixed + bmiSize); out.u32(bitsSize);
    out.i32(w); out.i32(h); // source size
    // BITMAPINFOHEADER: bottom row first (a positive height), 32 bits a pixel, BI_RGB
    out.u32(40); out.i32(w); out.i32(h); out.u16(1); out.u16(32); out.u32(0); out.u32(bitsSize); out.i32(0); out.i32(0); out.u32(0); out.u32(0);
    const bits = new Uint8Array(bitsSize);
    for (let y = 0, p = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p += 4) {
        const o = ((h - 1 - y) * w + x) * 4, a = rgba[o + 3];
        bits[p] = Math.round((rgba[o + 2] * a) / 255); bits[p + 1] = Math.round((rgba[o + 1] * a) / 255); bits[p + 2] = Math.round((rgba[o] * a) / 255); bits[p + 3] = a;
      }
    }
    out.raw(bits);
    end();
  };

  for (const [idx, it] of items.entries()) {
    if (it.kind === 'image') {
      const pic = pictures?.(it);
      if (!pic) continue;
      clipTo(it.clip);
      image(pic);
      continue;
    }
    clipTo(it.clip);
    if (it.kind === 'path') {
      if (!it.segs.some((s) => s.k !== 'M')) continue;
      if (it.fill) {
        const c = colorRef(it.fill);
        if (c === null) continue;
        use('brush', 'b' + c, (slot) => { begin(EMR.CREATEBRUSHINDIRECT); out.u32(slot); out.u32(0); out.u32(c); out.u32(0); end(); });
        stock('pen', NULL_PEN);
        path(it.segs);
        begin(EMR.FILLPATH); bounds(); end();
      } else if (it.stroke) {
        const c = colorRef(it.stroke.color);
        if (c === null) continue;
        const w = Math.max(1, Math.round(it.stroke.width * UNIT));
        const cap = it.stroke.cap === 'round' ? 0 : it.stroke.cap === 'square' ? 0x100 : 0x200;
        const join = it.stroke.join === 'round' ? 0 : it.stroke.join === 'bevel' ? 0x1000 : 0x2000;
        pen(c, w, cap, join);
        stock('brush', NULL_BRUSH);
        path(it.segs);
        // (an unsigned integer in the record, [MS-EMF] 2.3.11.21. Its note says GDI takes a FLOAT: a reader that takes these bits as
        // one gets a number below 1, no limit at all, and keeps GDI's own, 10; a FLOAT's bits read as an integer would let any corner spike)
        const own = it.stroke.join === 'miter' && it.stroke.miter;
        if (own) rec(EMR.SETMITERLIMIT, Math.max(1, Math.round(own)));
        begin(EMR.STROKEPATH); bounds(); end();
        if (own) rec(EMR.SETMITERLIMIT, 10);
      }
    } else {
      const c = colorRef(it.color);
      // (an outline drawn over its own letters: EMF's text has none, so the letters alone)
      if (c === null || !it.text || outlineOfPrevious(items, idx)) continue;
      // letters with only an outline (No fill): their outlines made a path and stroked, as GDI
      // does with text drawn inside a path bracket (BeginPath lists ExtTextOut among the
      // drawing functions that add to the path)
      const hollow = !!it.stroke;
      const height = Math.round(it.size * UNIT);
      const charset = emfCharset(it.text);
      use('font', `${it.family}/${height}/${it.bold}/${it.italic}/${it.angle ?? 0}/${charset}`, (slot) => {
        begin(EMR.EXTCREATEFONTINDIRECTW);
        out.u32(slot);
        // LOGFONTW
        out.i32(-height); out.i32(0); out.i32(Math.round((it.angle ?? 0) * 10)); out.i32(Math.round((it.angle ?? 0) * 10)); // height, width, escapement, orientation
        out.i32(it.bold ? 700 : 400);
        out.u8(it.italic ? 1 : 0); out.u8(0); out.u8(0);
        out.u8(charset); // DEFAULT_CHARSET, or Hebrew's or Arabic's (emfCharset)
        out.u8(4); // OUT_TT_PRECIS
        out.u8(0); out.u8(0); // default clipping and quality
        out.u8(0x22); // variable pitch, Swiss family
        out.utf16(fontName(it.family), 32);
        // the rest of LogFontPanose: full name, style, version fields and PANOSE, all unset
        out.utf16('', 64); out.utf16('', 32);
        for (let i = 0; i < 6; i++) out.u32(0);
        for (let i = 0; i < 12; i++) out.u8(0);
        end();
      });
      if (!hollow && c !== textColor) { rec(EMR.SETTEXTCOLOR, c); textColor = c; }
      const chars = [...it.text];
      const units: string[] = [];
      const dx: number[] = [];
      chars.forEach((ch, i) => {
        // characters beyond the basic plane take two UTF-16 units; the advance goes on the first
        for (let k = 0; k < ch.length; k++) { units.push(ch[k]); dx.push(k === 0 ? it.widths[i] ?? 0 : 0); }
      });
      // advances are rounded so they add up to the full width without drift
      let acc = 0, prev = 0;
      const dxUnits = dx.map((w) => { acc += w * UNIT; const r = Math.round(acc) - prev; prev += r; return r; });
      if (hollow) rec(EMR.BEGINPATH);
      begin(EMR.EXTTEXTOUTW);
      const x = X(it.x), y = Y(it.y), tw = dx.reduce((a, b) => a + b, 0) * UNIT;
      out.i32(x); out.i32(y - it.size * UNIT); out.i32(x + tw); out.i32(y + it.size * 0.3 * UNIT); // bounds
      out.u32(1); // GM_COMPATIBLE
      out.f32((25.4 / 72 / UNIT) * 100); out.f32((25.4 / 72 / UNIT) * 100); // page units to 0.01 mm
      out.i32(x); out.i32(y); // reference point
      out.u32(units.length);
      const offString = 76;
      const offDx = offString + Math.ceil((units.length * 2) / 4) * 4;
      out.u32(offString);
      // the letters go in the order they are written, each with its advance (logical order, as ExtTextOut takes them):
      // Windows puts right-to-left letters in the order they are seen and joins Arabic's. A right-to-left piece
      // (a Hebrew or Arabic paragraph's) runs right to left: ETO_RTLREADING, so its spaces, punctuation and numbers fall
      // where the screen has them (MS-EMF 2.1.11 ExtTextOutOptions)
      out.u32(it.rtl ? ETO_RTLREADING : 0);
      out.i32(0); out.i32(0); out.i32(-1); out.i32(-1); // no clipping rectangle
      out.u32(offDx);
      out.utf16(units.join(''), units.length);
      out.pad4();
      for (const d of dxUnits) out.i32(d);
      end();
      if (hollow) {
        rec(EMR.ENDPATH);
        pen(c, Math.max(1, Math.round((it.stroke ?? 0) * UNIT)), 0, 0); // round caps and joins, as the screen's outline
        stock('brush', NULL_BRUSH);
        begin(EMR.STROKEPATH); bounds(); end();
      }
    }
  }

  // put the stock pen, brush and font back before deleting ours
  const stocks = { pen: NULL_PEN, brush: NULL_BRUSH, font: SYSTEM_FONT };
  for (const kind of ['pen', 'brush', 'font'] as const) {
    const c = cur[kind];
    if (!c || c.slot < 0) continue;
    begin(EMR.SELECTOBJECT); out.u32(stocks[kind]); end();
    rec(EMR.DELETEOBJECT, c.slot);
  }
  begin(EMR.EOF); out.u32(0); out.u32(16); out.u32(20); end();

  out.setU32(bytesAt, out.length);
  out.setU32(recordsAt, records);
  return out.bytes();
}

/** Where a picture goes in the EMF (points) and the pixels drawn there. */
export interface PlacedPicture { pixels: EmfPixels; x: number; y: number; w: number; h: number }

/**
 * The EMF with its pictures (File ▸ Export ▸ Export Picture, a copy on Windows, the picture kept
 * with a ChemDraw object): each picture's pixels read, then made no sharper than PICTURE_DPI where
 * it is drawn before the next is read, so a big photo doesn't stay in memory at its own size.
 */
export async function itemsToEmfWithPictures(items: Item[], box: EmfBox, pixels: ReadPixels): Promise<Uint8Array> {
  const got = new Map<ImageItem, PlacedPicture | null>(), part = keepLastPart(pixels);
  // (the last picture's pixels kept for the next item, the same picture again; no others)
  let lastSrc = '', lastPx: EmfPixels | null = null;
  for (const it of items) {
    if (it.kind !== 'image') continue;
    if (!lastSrc || lastSrc !== it.src) { lastSrc = it.src; lastPx = null; lastPx = await pixels(it.src).catch(() => null); }
    const own = lastPx && await ownPixels(it, lastPx, part);
    got.set(it, own ? placed(own.it, own.px) : null);
  }
  lastPx = null;
  return itemsToEmf(items, box, (it) => got.get(it));
}

/**
 * A cropped picture and its pixels, to draw it from: a photo too large to read whole at its own size
 * has the part shown read again on its own (by `pixels`, as the whole was), so a small crop of it keeps
 * the photo's resolution.
 */
export async function ownPixels(it: ImageItem, px: EmfPixels, pixels: ReadPixels): Promise<{ it: ImageItem; px: EmfPixels }> {
  const c = it.crop;
  if (!px.reduced || !c || ![c.l, c.t, c.r, c.b].every(Number.isFinite)) return { it, px };
  // (a side cropped by less than nothing has room added there: it stays, counted by the size of the part)
  const cut = { l: Math.max(0, c.l), t: Math.max(0, c.t), r: Math.max(0, c.r), b: Math.max(0, c.b) };
  const room = Math.min(c.l, c.t, c.r, c.b) < 0, w = 1 - cut.l - cut.r, h = 1 - cut.t - cut.b;
  if (room && (!(cut.l || cut.t || cut.r || cut.b) || !(w > 0 && h > 0))) return { it, px };
  const part = await pixels(it.src, cut).catch(() => null);
  if (!part?.part) return { it, px };
  return { it: { ...it, crop: room ? { l: Math.min(0, c.l) / w, t: Math.min(0, c.t) / h, r: Math.min(0, c.r) / w, b: Math.min(0, c.b) / h } : undefined }, px: part };
}

/** `pixels` with the last part read kept, so a photo cropped alike in many places has that part read once. */
export function keepLastPart(pixels: ReadPixels): ReadPixels {
  let last: { key: string; got: Promise<EmfPixels | null> } | null = null;
  return (src, part) => {
    if (!part) return pixels(src);
    const key = `${part.l},${part.t},${part.r},${part.b}|${src}`;
    if (last?.key !== key) last = { key, got: pixels(src, part) };
    return last.got;
  };
}

/** Pictures in an EMF are made no sharper than this where they are drawn (print quality). */
export const PICTURE_DPI = 300;
/** At most this many pixels in one picture made for the EMF. */
const MOST_PIXELS = 16e6;

/**
 * The cells one side of a picture is made smaller into: `n` of them, each `step` of its own pixels, the first at `from`;
 * nothing before `lo` or past `hi` counts. `soft`: a pixel counts less the further it is from a cell's middle, to none a
 * whole cell away (a triangle, as picture programs make pictures smaller), so a fine pattern shows no stripes; else all a cell covers count alike.
 */
interface Cells { from: number; step: number; n: number; lo: number; hi: number; soft: boolean }

/** For each of the picture's own rows or columns, the cells it counts in and by how much; a cell's own add up to 1. */
function sharesOf(c: Cells): { cell: number; part: number }[][] {
  const out: { cell: number; part: number }[][] = Array.from({ length: Math.ceil(c.hi) }, () => []);
  // (how much of a cell's weight is before a place, from -1 to 1 across its reach)
  const before = (t: number, soft: boolean) => { const u = Math.max(-1, Math.min(1, t)); return !soft ? (u + 1) / 2 : u < 0 ? (u + 1) ** 2 / 2 : 1 - (1 - u) ** 2 / 2; };
  for (let cell = 0; cell < c.n; cell++) {
    const mid = c.from + (cell + 0.5) * c.step;
    // (one at the picture's edge has nothing past it to count: all it covers alike, not more of one side)
    const soft = c.soft && mid - c.step > c.lo - 1e-6 && mid + c.step < c.hi + 1e-6, reach = soft ? c.step : c.step / 2, a = Math.max(c.lo, mid - reach), b = Math.min(c.hi, mid + reach);
    const at = (v: number) => before((Math.max(a, Math.min(b, v)) - mid) / reach, soft), all = at(b) - at(a);
    if (b - a < 1e-6 || !(all > 0)) continue;
    for (let s = Math.floor(a); s < b; s++) {
      const part = (at(s + 1) - at(s)) / all;
      if (part > 1e-6) out[s].push({ cell, part });
    }
  }
  return out;
}

/** A part of a picture made smaller: each pixel the average of the picture's own it stands for. */
function reduced(px: EmfPixels, across: Cells, down: Cells): EmfPixels {
  const w = across.n, h = down.n, from = px.rgba, rgba = new Uint8Array(w * h * 4), row = new Float64Array(w * 4);
  const xs = sharesOf(across), ys = sharesOf(down);
  // (only the rows being added up are kept, at most the few one of the picture's own counts in; each is written once its last one is in)
  // (the columns that count at all: a crop leaves the others out)
  let left = 0, right = xs.length;
  while (left < right && !xs[left].length) left++; // bounded: each pass counts one column
  while (right > left && !xs[right - 1].length) right--; // bounded: each pass counts one column
  const last = new Int32Array(h).fill(-1), adding = new Map<number, Float64Array>(), spare: Float64Array[] = [];
  ys.forEach((parts, sy) => { for (const { cell } of parts) last[cell] = sy; });
  for (let sy = 0; sy < ys.length; sy++) {
    if (!ys[sy].length) continue;
    row.fill(0);
    for (let sx = left, i = (sy * px.w + left) * 4; sx < right; sx++, i += 4) {
      const al = from[i + 3];
      if (al) for (const { cell, part } of xs[sx]) {
        const o = cell * 4, v = al * part;
        row[o] += from[i] * v; row[o + 1] += from[i + 1] * v; row[o + 2] += from[i + 2] * v; row[o + 3] += v;
      }
    }
    for (const { cell, part } of ys[sy]) {
      const sums = adding.get(cell) ?? spare.pop()?.fill(0) ?? new Float64Array(w * 4);
      for (let x = 0; x < row.length; x++) sums[x] += row[x] * part;
      if (last[cell] > sy) { adding.set(cell, sums); continue; }
      for (let x = 0, o = cell * w * 4; x < sums.length; x += 4, o += 4) {
        const A = sums[x + 3];
        if (A <= 0) continue;
        for (let k = 0; k < 3; k++) rgba[o + k] = Math.round(sums[x + k] / A);
        rgba[o + 3] = Math.round(A);
      }
      adding.delete(cell);
      spare.push(sums);
    }
  }
  return { ...px, w, h, rgba };
}

/**
 * The pixels to draw for a picture, and where (in points): as they are when the picture shows
 * them whole at no more than PICTURE_DPI, else made again for its box (cropped, flipped, rounded
 * and turned as the screen shows it, see-through outside, and made smaller by averaging), so
 * every EMF reader draws it the same with a plain bitmap.
 */
export function placed(it: ImageItem, px: EmfPixels, dpi = PICTURE_DPI): PlacedPicture | null {
  if (!(px.w > 0 && px.h > 0) || px.rgba.length < px.w * px.h * 4 || !(it.w > 0 && it.h > 0)) return null;
  const c = it.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const fw = cropFraction(c.l, c.r), fh = cropFraction(c.t, c.b);
  // the picture's own pixels a point, and the most kept
  const ownX = (px.w * fw) / it.w, ownY = (px.h * fh) / it.h, own = Math.max(ownX, ownY);
  const a = ((it.rot ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const bw = Math.abs(it.w * cos) + Math.abs(it.h * sin), bh = Math.abs(it.w * sin) + Math.abs(it.h * cos);
  const k = Math.min(own, dpi / 72, Math.sqrt(MOST_PIXELS / Math.max(1e-6, bw * bh)));
  const plain = !(c.l || c.t || c.r || c.b) && !it.rot && !it.flipH && !it.flipV && !it.radius;
  if (plain && k >= own - 1e-9) return { pixels: px, x: it.x, y: it.y, w: it.w, h: it.h };
  const W = Math.max(1, Math.round(bw * k)), H = Math.max(1, Math.round(bh * k));
  const rgba = new Uint8Array(W * H * 4);
  const r = Math.min(it.radius ?? 0, it.w / 2, it.h / 2);
  // made smaller: a picture that stands straight is made just as many pixels across and down as it is drawn with, so
  // a fine pattern shows no stripes whatever the sizes are. A slanted one is the average of up
  // to 3 × 3 samples, of the picture made a whole number of times smaller first when it is over 3 times finer
  // (each way by itself, for a picture squeezed one way; and only of the part shown, so nothing cropped off shows at its edge)
  const quarter = ((it.rot ?? 0) / 90) % 2, straight = Number.isInteger(quarter);
  const cells = (lead: number, f: number, size: number, own1: number, n: number): Cells => {
    const from = lead * size, all = f * size, lo = Math.max(0, from), hi = Math.min(size, from + all);
    // (one drawn with as many pixels as it has is left sharp: a crop leaves part of a pixel, half at most)
    if (straight && all > n + 0.5 + 1e-6 && hi > lo) return { from, step: all / n, n, lo, hi, soft: true };
    const times = !straight && own1 / k > 3 + 1e-9 ? Math.floor(own1 / k + 1e-9) : 1;
    const x0 = Math.min(size - 1, Math.floor(lo + 1e-6)), x1 = Math.min(size, Math.max(x0 + 1, Math.ceil(hi - 1e-6)));
    return { from: x0, step: times, n: Math.ceil((x1 - x0) / times), lo: x0, hi: x1, soft: false };
  };
  const across = cells(c.l, fw, px.w, ownX, quarter ? H : W), down = cells(c.t, fh, px.h, ownY, quarter ? W : H);
  // (a side not made smaller holds only the part shown; with neither made smaller it is the picture's own pixels)
  const fewer = across.step > 1 || down.step > 1, src = fewer ? reduced(px, across, down) : px;
  const inCell = (c: Cells, v: number, size: number) => (fewer ? Math.min(c.n - 1, Math.max(0, Math.floor((v - c.from) / c.step))) : Math.min(size - 1, Math.max(0, Math.floor(v))));
  const ss = Math.max(1, Math.min(3, Math.ceil(own / k - 1e-9)));
  // (one sample is enough along a side that has a cell for each pixel drawn; the rounded corners and an inset's edge take them all)
  const every = r > 0 || Math.min(c.l, c.t, c.r, c.b) < 0, oneX = !every && (quarter ? down : across).soft, oneY = !every && (quarter ? across : down).soft;
  const ssx = oneX ? 1 : ss, ssy = oneY ? 1 : ss, n = ssx * ssy;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy0 = 0; sy0 < ssy; sy0++) {
        for (let sx0 = 0; sx0 < ssx; sx0++) {
          // this sample, from the picture's middle, turned back and flipped back
          const ox = ((x + (sx0 + 0.5) / ssx) / W - 0.5) * bw, oy = ((y + (sy0 + 0.5) / ssy) / H - 0.5) * bh;
          let lx = ox * cos + oy * sin, ly = -ox * sin + oy * cos;
          if (it.flipH) lx = -lx;
          if (it.flipV) ly = -ly;
          const u = lx + it.w / 2, v = ly + it.h / 2;
          if (u < 0 || v < 0 || u >= it.w || v >= it.h) continue;
          if (r > 0) {
            // outside a rounded corner
            const qx = Math.max(0, Math.abs(lx) - (it.w / 2 - r)), qy = Math.max(0, Math.abs(ly) - (it.h / 2 - r));
            if (qx * qx + qy * qy > r * r) continue;
          }
          // (a side cropped by a negative amount is an inset: outside the picture's own pixels, see-through)
          const fx = c.l + (u / it.w) * fw, fy = c.t + (v / it.h) * fh;
          if (fx < 0 || fy < 0 || fx > 1 || fy > 1) continue;
          const from = (inCell(down, fy * px.h, px.h) * src.w + inCell(across, fx * px.w, px.w)) * 4, al = src.rgba[from + 3];
          R += src.rgba[from] * al; G += src.rgba[from + 1] * al; B += src.rgba[from + 2] * al; A += al;
        }
      }
      if (!A) continue;
      const to = (y * W + x) * 4;
      rgba[to] = Math.round(R / A); rgba[to + 1] = Math.round(G / A); rgba[to + 2] = Math.round(B / A); rgba[to + 3] = Math.round(A / n);
    }
  }
  return { pixels: { w: W, h: H, rgba }, x: it.x + it.w / 2 - bw / 2, y: it.y + it.h / 2 - bh / 2, w: bw, h: bh };
}

/** Windows colour (0x00BBGGRR); null for fully transparent. Partly transparent colours are mixed with white. */
function colorRef(css: string): number | null {
  const { r, g, b, a } = parseColor(css);
  if (a <= 0.01) return null;
  const mix = (v: number) => Math.round(v * a + 255 * (1 - a));
  return mix(r) | (mix(g) << 8) | (mix(b) << 16);
}

/** The font Office should use: the first named family, with generic names mapped to Arial. */
function fontName(family: string): string {
  const f = family.trim();
  return !f || /^(sans-serif|system-ui|helvetica)$/i.test(f) ? 'Arial' : f.slice(0, 31);
}

// ---------------------------------------------------------------- the drawing inside the picture

const EMR_COMMENT = 70;
/** Starts our comment record's data; then a format number, the packed text's length and the packed text. */
const DRAWING_MARK = new TextEncoder().encode('ChemIllustrator CDXML');

/**
 * The picture with the drawing it shows tucked inside, as a private comment record ([MS-EMF]
 * 2.3.3.1: programs that show the picture skip it). Word and PowerPoint keep the picture as it
 * was pasted, so the structure can come back when the picture is copied out of them again.
 */
export function withDrawing(emf0: Uint8Array, cdxml: string): Uint8Array {
  if (emf0.length < 88 || new DataView(emf0.buffer, emf0.byteOffset, emf0.byteLength).getUint32(0, true) !== 1 || new DataView(emf0.buffer, emf0.byteOffset, emf0.byteLength).getUint32(40, true) !== 0x464d4520) return emf0;
  // a drawing already inside (a picture exported again) is replaced, not joined by a second
  const emf = withoutDrawing(emf0);
  const v = new DataView(emf.buffer, emf.byteOffset, emf.byteLength);
  const packed = deflateSync(new TextEncoder().encode(cdxml), { level: 9 });
  const dataSize = DRAWING_MARK.length + 8 + packed.length;
  const size = 12 + Math.ceil(dataSize / 4) * 4;
  const headerSize = v.getUint32(4, true);
  const out = new Uint8Array(emf.length + size);
  const o = new DataView(out.buffer);
  out.set(emf.subarray(0, headerSize), 0);
  o.setUint32(headerSize, EMR_COMMENT, true);
  o.setUint32(headerSize + 4, size, true);
  o.setUint32(headerSize + 8, dataSize, true);
  out.set(DRAWING_MARK, headerSize + 12);
  o.setUint32(headerSize + 12 + DRAWING_MARK.length, 1, true);
  o.setUint32(headerSize + 16 + DRAWING_MARK.length, packed.length, true);
  out.set(packed, headerSize + 20 + DRAWING_MARK.length);
  out.set(emf.subarray(headerSize), headerSize + size);
  // the header's file size and record count
  o.setUint32(48, out.length, true);
  o.setUint32(52, v.getUint32(52, true) + 1, true);
  return out;
}

/** An EMF without the comment records withDrawing made (the header's size and record count made right), the same one when it has none. */
function withoutDrawing(emf: Uint8Array): Uint8Array {
  const v = new DataView(emf.buffer, emf.byteOffset, emf.byteLength);
  const parts: Uint8Array[] = [];
  let removed = 0, from = 0;
  for (let at = v.getUint32(4, true); at + 8 <= emf.length;) {
    const type = v.getUint32(at, true), size = v.getUint32(at + 4, true);
    // (a record with nothing but its type and size, 8 bytes, such as EMR_SAVEDC, is passed over)
    if (size < 8 || at + size > emf.length) break;
    if (type === EMR_COMMENT && size >= 12 + DRAWING_MARK.length && v.getUint32(at + 8, true) >= DRAWING_MARK.length && DRAWING_MARK.every((b, i) => emf[at + 12 + i] === b)) {
      parts.push(emf.subarray(from, at));
      from = at + size;
      removed++;
    }
    at += size;
  }
  if (!removed) return emf;
  parts.push(emf.subarray(from));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  const o = new DataView(out.buffer);
  o.setUint32(48, out.length, true);
  o.setUint32(52, Math.max(0, v.getUint32(52, true) - removed), true);
  return out;
}

/** The drawing tucked inside a picture by withDrawing (as CDXML text), or null when there is none. */
export function drawingInEmf(emf: Uint8Array): string | null {
  try {
    const v = new DataView(emf.buffer, emf.byteOffset, emf.byteLength);
    if (emf.length < 88 || v.getUint32(0, true) !== 1 || v.getUint32(40, true) !== 0x464d4520) return null;
    for (let at = 0; at + 12 <= emf.length;) {
      const type = v.getUint32(at, true), size = v.getUint32(at + 4, true);
      if (size < 8 || at + size > emf.length || type === 14) return null;
      if (type === EMR_COMMENT) {
        const data = emf.subarray(at + 12, at + 12 + Math.min(v.getUint32(at + 8, true), size - 12));
        if (data.length > DRAWING_MARK.length + 8 && DRAWING_MARK.every((b, i) => data[i] === b)) {
          const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
          const n = d.getUint32(DRAWING_MARK.length + 4, true);
          const packed = data.subarray(DRAWING_MARK.length + 8, DRAWING_MARK.length + 8 + n);
          const text = inflateCapped(packed, { raw: true });
          return text ? new TextDecoder().decode(text) : null;
        }
      }
      at += size;
    }
  } catch {
    // damaged or cut short: just a picture
  }
  return null;
}
