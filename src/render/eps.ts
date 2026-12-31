// Encapsulated PostScript pictures (EPSF 3.0), for journals and layout programs that still ask
// for EPS. Written from Adobe's PostScript Language Reference (third edition) and the EPSF 3.0
// specification, using only Level 2 operators. The shapes and text are the same recorded items
// as the SVG, EMF and PDF pictures. Text uses the PostScript fonts every printer and reader has
// (Helvetica, Times, Courier, and Symbol for Greek letters and arrows), set to Windows' Western
// character set so accented letters and dashes come out right. Pictures inside are stored
// LZW-compressed; EPS has no see-through colours, so those are blended with white.

import { Item, Seg, VecPath, outlineOfPrevious, parseColor } from './vector';
import type { EmfBox } from './emf';
import { pieceLook, textPieces, standardFont, type PdfImage } from '../io/pdf';
import { visualText } from '../text/bidi';
import { lzw } from './tiff';
import { cropFraction } from './crop';
import { TURNED } from './image-header';

const num = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

function pathOps(segs: Seg[]): string {
  return segs.map((s) => {
    switch (s.k) {
      case 'M': return `${num(s.x)} ${num(s.y)} m`;
      case 'L': return `${num(s.x)} ${num(s.y)} l`;
      case 'C': return `${num(s.x1)} ${num(s.y1)} ${num(s.x2)} ${num(s.y2)} ${num(s.x)} ${num(s.y)} c`;
      case 'Z': return 'h';
    }
  }).join(' ');
}

function psString(codes: number[]): string {
  let s = '(';
  for (const c of codes) {
    if (c === 0x28 || c === 0x29 || c === 0x5c) s += '\\' + String.fromCharCode(c);
    else if (c < 0x20 || c > 0x7e) s += '\\' + c.toString(8).padStart(3, '0');
    else s += String.fromCharCode(c);
  }
  return s + ')';
}

/** Bytes as ASCII85 (PostScript's ~> ended text form of binary data), in lines of 75. */
export function ascii85(b: Uint8Array): string {
  let out = '', line = 0;
  const push = (s: string) => {
    for (const ch of s) { out += ch; if (++line === 75) { out += '\n'; line = 0; } }
  };
  for (let i = 0; i < b.length; i += 4) {
    const n = Math.min(4, b.length - i);
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? b[i + k] : 0);
    if (v === 0 && n === 4) { push('z'); continue; }
    const d: string[] = [];
    for (let k = 0; k < 5; k++) { d.unshift(String.fromCharCode(33 + (v % 85))); v = Math.floor(v / 85); }
    push(d.slice(0, n + 1).join(''));
  }
  return out + '~>';
}

/**
 * Glyph names for Windows' Western characters that ISO Latin-1 puts elsewhere (0x80–0x9F, and the straight quotes),
 * and the hyphen, whose code is a minus sign in PostScript's ISOLatin1Encoding (PostScript Language Reference, third edition, Appendix E).
 */
const WIN_ANSI_NAMES: Record<number, string> = {
  0x27: 'quotesingle', 0x2d: 'hyphen', 0x60: 'grave',
  0x80: 'Euro', 0x82: 'quotesinglbase', 0x83: 'florin', 0x84: 'quotedblbase', 0x85: 'ellipsis', 0x86: 'dagger', 0x87: 'daggerdbl',
  0x88: 'circumflex', 0x89: 'perthousand', 0x8a: 'Scaron', 0x8b: 'guilsinglleft', 0x8c: 'OE', 0x8e: 'Zcaron', 0x91: 'quoteleft',
  0x92: 'quoteright', 0x93: 'quotedblleft', 0x94: 'quotedblright', 0x95: 'bullet', 0x96: 'endash', 0x97: 'emdash', 0x98: 'tilde',
  0x99: 'trademark', 0x9a: 'scaron', 0x9b: 'guilsinglright', 0x9c: 'oe', 0x9e: 'zcaron', 0x9f: 'Ydieresis',
};

/**
 * An EPS file of the items, one point to one PostScript unit, `box` being the picture's edge.
 * `image` gives a picture's pixels (null draws a grey box in its place).
 */
export async function itemsToEps(items: Item[], box: EmfBox, image: (src: string) => Promise<PdfImage | null>, title = 'Drawing'): Promise<string> {
  const W = box.x2 - box.x1, H = box.y2 - box.y1;
  const fonts = new Map<string, string>();
  const body: string[] = [];
  const colour = (c: string) => {
    const k = parseColor(c);
    // no see-through in PostScript: mix with white
    const mix = (v: number) => num((v / 255) * k.a + (1 - k.a));
    return { v: `${mix(k.r)} ${mix(k.g)} ${mix(k.b)}`, a: k.a };
  };
  const fontKey = (name: string) => {
    let f = fonts.get(name);
    if (!f) { f = `F${fonts.size + 1}`; fonts.set(name, f); }
    return f;
  };
  for (const [idx, it] of items.entries()) {
    const at = body.length;
    if (it.kind === 'path') {
      if (!it.segs.some((s) => s.k !== 'M')) continue;
      const paint = colour(it.fill ?? it.stroke!.color);
      if (paint.a <= 0) continue;
      if (it.fill) body.push(`${paint.v} rg np ${pathOps(it.segs)} f`);
      else {
        const st = it.stroke!;
        const cap = { butt: 0, round: 1, square: 2 }[st.cap] ?? 0, join = { miter: 0, round: 1, bevel: 2 }[st.join] ?? 0;
        // (a corner's own limit, then PostScript's 10 again, as the next path isn't in a gsave of its own)
        const own = st.join === 'miter' && st.miter;
        body.push(`${paint.v} rg ${num(st.width)} w ${cap} J ${join} j${own ? ` ${num(Math.max(1, own))} ml` : ''} np ${pathOps(it.segs)} S${own ? ' 10 ml' : ''}`);
      }
    } else if (it.kind === 'text') {
      const paint = colour(it.color);
      // (an outline drawn over its own letters: left out, the letters alone)
      if (paint.a <= 0 || !it.text || outlineOfPrevious(items, idx)) continue;
      body.push(`gsave ${paint.v} rg ${num(it.x)} ${num(it.y)} translate ${num(-(it.angle ?? 0))} rotate 1 -1 scale${it.stroke ? ' np' : ''}`);
      // (right-to-left text: its letters in the order they are seen, as the screen and a PDF show them; show draws
      // characters in the order given)
      const seen = visualText(it.text, it.widths, !!it.rtl);
      for (const p of textPieces(seen.text, seen.widths)) {
        const f = fontKey(p.symbol ? 'Symbol' : standardFont(it.family, it.bold, it.italic));
        // letters with only an outline (No fill): their outlines added to the path and stroked, not
        // filled by show (PostScript Language Reference, charpath: false keeps them for stroking)
        const look = pieceLook(p, it.size);
        body.push(`${f} ${num(look.size)} sf ${num(p.dx)} ${num(look.up)} m ${psString(p.codes)} ${it.stroke ? 'false charpath' : 'show'}`);
      }
      if (it.stroke) body.push(`${num(it.stroke)} w 1 J 1 j S`);
      body.push('grestore');
    } else {
      const c = it.crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const iw = it.w / cropFraction(c.l, c.r), ih = it.h / cropFraction(c.t, c.b);
      // turned about its middle and flipped about it (as the PDF has it), then cut to its box, rounded when it is
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      const turn = it.rot || it.flipH || it.flipV
        ? ` ${num(cx)} ${num(cy)} translate${it.rot ? ` ${num(it.rot)} rotate` : ''}${it.flipH || it.flipV ? ` ${it.flipH ? -1 : 1} ${it.flipV ? -1 : 1} scale` : ''} ${num(-cx)} ${num(-cy)} translate`
        : '';
      let cut = `${num(it.x)} ${num(it.y)} ${num(it.w)} ${num(it.h)} rectclip`;
      if (it.radius) {
        const p = new VecPath();
        p.roundRect(it.x, it.y, it.w, it.h, it.radius);
        cut = `np ${pathOps(p.segs)} clip np`;
      }
      body.push(`gsave${turn} ${cut}`);
      const img = await image(it.src).catch(() => null);
      if (!img) body.push(`0.85 0.85 0.85 rg ${num(it.x)} ${num(it.y)} ${num(it.w)} ${num(it.h)} rectfill`);
      else {
        let data: Uint8Array, filter: string, comps: number, decode = '';
        if (img.kind === 'jpeg') {
          data = img.bytes; filter = '/DCTDecode filter'; comps = img.components;
          // (Adobe programs store CMYK inverted: only their JPEGs, marked with APP14, are turned back)
          if (comps === 4 && img.adobe) decode = ' /Decode [1 0 1 0 1 0 1 0]';
        } else {
          data = img.rgb;
          if (img.alpha) {
            data = img.rgb.slice();
            for (let i = 0; i < img.alpha.length; i++) for (let k = 0; k < 3; k++) data[i * 3 + k] = Math.round((data[i * 3 + k] * img.alpha[i] + 255 * (255 - img.alpha[i])) / 255);
          }
          data = lzw(data); filter = '/LZWDecode filter'; comps = 3;
        }
        // (a photo turned by its Exif orientation, which PostScript doesn't look at)
        const turned = img.kind === 'jpeg' ? TURNED[img.turn ?? 1] : undefined;
        const space = comps === 1 ? '/DeviceGray' : comps === 4 ? '/DeviceCMYK' : '/DeviceRGB';
        body.push(
          `${num(it.x - c.l * iw)} ${num(it.y - c.t * ih)} translate ${num(iw)} ${num(ih)} scale${turned ? ` [${turned.join(' ')}] concat` : ''} ${space} setcolorspace`,
          `<< /ImageType 1 /Width ${img.w} /Height ${img.h} /BitsPerComponent 8${decode || ` /Decode [${Array(comps).fill('0 1').join(' ')}]`} /ImageMatrix [${img.w} 0 0 ${img.h} 0 0]`,
          `/DataSource currentfile /ASCII85Decode filter ${filter} >> image`,
          ascii85(data),
        );
      }
      body.push('grestore');
    }
    // cut off by a rectangle (a table row of exact height)
    const c = it.clip;
    if (c && body.length > at) {
      body.splice(at, 0, c.turned ? `gsave newpath ${c.turned.map((p, i) => `${num(p.x)} ${num(p.y)} ${i ? 'lineto' : 'moveto'}`).join(' ')} closepath clip newpath` : `gsave ${num(c.x1)} ${num(c.y1)} ${num(c.x2 - c.x1)} ${num(c.y2 - c.y1)} rectclip`);
      body.push('grestore');
    }
  }
  const bb = (v: number, up: boolean) => (up ? Math.ceil(v) : Math.floor(v));
  // each text font set to Windows' Western characters (Symbol keeps its own)
  const fontDefs = [...fonts].map(([name, key]) => name === 'Symbol'
    ? `/${key} /Symbol findfont def`
    : `/${key} /${name} findfont dup length dict begin { 1 index /FID ne { def } { pop pop } ifelse } forall /Encoding ISOLatin1Encoding 256 array copy ${Object.entries(WIN_ANSI_NAMES).map(([c, n]) => `dup ${c} /${n} put`).join(' ')} def currentdict end /${name}-Win exch definefont def`);
  const safeTitle = title.replace(/[^\x20-\x7e]/g, '?');
  return [
    '%!PS-Adobe-3.0 EPSF-3.0',
    `%%BoundingBox: 0 0 ${bb(W, true)} ${bb(H, true)}`,
    `%%HiResBoundingBox: 0 0 ${num(W)} ${num(H)}`,
    `%%Title: ${safeTitle}`,
    '%%Creator: Chemweave',
    '%%LanguageLevel: 2',
    ...(fonts.size ? [...fonts.keys()].map((f, i) => `${i ? '%%+' : '%%DocumentNeededResources:'} font ${f}`) : []),
    '%%Pages: 1',
    '%%EndComments',
    '%%BeginProlog',
    '/ci_eps 20 dict def ci_eps begin',
    '/m /moveto load def /l /lineto load def /c /curveto load def /h /closepath load def /np /newpath load def',
    '/f /fill load def /S /stroke load def /w /setlinewidth load def /J /setlinecap load def /j /setlinejoin load def /ml /setmiterlimit load def',
    '/rg /setrgbcolor load def /sf { scalefont setfont } bind def',
    'end',
    '%%EndProlog',
    '%%Page: 1 1',
    'save ci_eps begin',
    ...fontDefs,
    // points from the top left, as recorded: flip the y axis
    `0 ${num(H)} translate 1 -1 scale ${num(-box.x1)} ${num(-box.y1)} translate`,
    ...body,
    'end restore',
    'showpage',
    '%%EOF',
    '',
  ].join('\n');
}
