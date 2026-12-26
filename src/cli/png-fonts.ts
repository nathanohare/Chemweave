// The fonts for PNG pictures on the command line, chosen as the app's PDF export chooses them
// (fonts.ts and pdf-fallback.ts): a font that comes with the app is used as it is, any other
// font gets its free stand-in with the same letter widths (Tinos for Times New Roman, Cousine for
// Courier New, Arimo for Arial, Carlito for Calibri...), and a character none of those has comes
// from the Noto fonts the PDF falls back on (symbols, arrows, Chinese and Japanese, Hebrew, Arabic).
//
// resvg, which draws the picture, knows a font only by the name inside it, and gives each
// character the first font in the list that has it only for some characters, so the choice is
// made here: each file is loaded under a name of its own ("Chemweave tinos greek"), and each
// text of the SVG is cut into runs, each naming the file that has its characters. The files on
// disk are not changed; the new names are made in memory for each picture.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { woffToSfnt, fontInfo, type FontSource } from '../io/font-embed';
import { bundledFacesFrom } from '../font-list';
import { TrueType } from '../io/pdf-fonts';
import { FALLBACK_PACKAGES, fallbackFamily, fallbackPicks, hasKana, type FallbackFamily } from '../io/pdf-fallback';
import { symbolFontText } from '../io/pdf';
import { forcedRtlText, shapeArabic, visualText } from '../text/bidi';
import { standInFont } from '../text/font-standins';
import { kernUnits } from '../text/font-measure';
import { UNITS_PER_EM } from '../text/font-widths';
import { charOfNumber } from '../text/char-number';
import { arialWidth } from '../text-metrics';
import { pictureMeasure, type TextMeasure } from '../render/renderer';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

let root: string | null = null;

/** The folder that holds @fontsource: dist-cli/fonts beside the built command line, else node_modules. */
function fontRoot(): string {
  if (root) return root;
  const beside = join(here, 'fonts');
  // (a package's main file is node_modules/@fontsource/arimo/index.css: three folders up is node_modules)
  root = existsSync(join(beside, '@fontsource')) ? beside : dirname(dirname(dirname(require.resolve('@fontsource/arimo'))));
  return root;
}

const pkgPath = (pkg: string, file: string) => join(fontRoot(), '@fontsource', pkg, file);

/** The subsets each bundled font comes in, as the app bundles them (fonts.ts). */
const SUBSETS = ['latin', 'latin-ext', 'greek'];

/** One font file, under the name it is loaded under. */
export interface Face {
  family: string;
  font: TrueType;
  /** The TrueType file with its new name, for resvg. */
  data: Uint8Array;
}

const faces = new Map<string, Face | null>();

/** A font file of a package (null when it isn't there), loaded under the name `family`. */
function face(pkg: string, file: string, family: string): Face | null {
  const k = `${pkg}/${file}`;
  if (faces.has(k)) return faces.get(k)!;
  const path = pkgPath(pkg, `files/${file}`);
  let f: Face | null = null;
  if (existsSync(path)) {
    const sfnt = woffToSfnt(new Uint8Array(readFileSync(path)));
    f = { family, font: new TrueType(sfnt), data: renamed(sfnt, family) };
  }
  faces.set(k, f);
  return f;
}

/** The package of a font that comes with the app, or of the free stand-in for any other font. */
export function packageOf(family: string): string {
  const pkg = family.trim().toLowerCase().replace(/\s+/g, '-');
  if (/^[a-z0-9-]+$/.test(pkg) && !pkg.startsWith('noto-sans-') && existsSync(pkgPath(pkg, `files/${pkg}-latin-400-normal.woff`))) return pkg;
  return standInFont(family).toLowerCase();
}

/** A font's files, Latin first, each the nearest face to the one asked for (a font without bold or italic uses the one it has). */
function familyFaces(pkg: string, bold: boolean, italic: boolean): Face[] {
  const out: Face[] = [];
  for (const sub of SUBSETS) {
    for (const [b, i] of [[bold, italic], [false, italic], [bold, false], [false, false]] as const) {
      const f = face(pkg, `${pkg}-${sub}-${b ? 700 : 400}-${i ? 'italic' : 'normal'}.woff`, `Chemweave ${pkg} ${sub}`);
      if (f) { out.push(f); break; }
    }
  }
  return out;
}

let fallbacks: FallbackFamily[] | null = null;

/** The fonts to fall back on, as the PDF has them (each package's own script's files and the characters each holds). */
function fallbackFamilies(): FallbackFamily[] {
  if (!fallbacks) {
    fallbacks = FALLBACK_PACKAGES.flatMap((pkg) => {
      const path = pkgPath(pkg, 'unicode.json');
      return existsSync(path) ? [fallbackFamily(pkg, JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>)] : [];
    });
  }
  return fallbacks;
}

/** The fallback files for one character (kept: a long text has few different characters, and each look-up goes through every file's ranges). */
const picked = new Map<string, { pkg: string; subset: string }[]>();

/** The faces to try for one character, in order: the font's own, Arimo's, then the fallback files whose range takes it in. */
function* candidates(own: Face[], plain: Face[], ch: string, kana: boolean): Generator<Face> {
  yield* own;
  yield* plain;
  const k = (kana ? 'j' : 'c') + ch;
  let picks = picked.get(k);
  if (!picks) { picks = fallbackPicks(fallbackFamilies(), [ch], '', kana); picked.set(k, picks); }
  for (const { pkg, subset } of picks) {
    const f = face(pkg, `${pkg}-${subset}-400-normal.woff`, `Chemweave ${pkg} ${subset}`);
    if (f) yield f;
  }
}

const unescape = (t: string) => t.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m: string, e: string) => {
  const k = e.toLowerCase();
  // (a number with no character, past U+10FFFF, NUL or a surrogate half, is left as written)
  if (k[0] === '#') return charOfNumber(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) ?? m;
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[k];
});
const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (t: string) => escape(t).replace(/"/g, '&quot;');

/** Characters drawn with whatever font is next to them: spaces, joiners, variation selectors (they show nothing of their own). */
const FOLLOWS = /^[\s\p{Default_Ignorable_Code_Point}]$/u;
/** Accents put on the letter before: drawn in its font when that has them. */
const MARK = /^\p{M}$/u;

/** An attribute, in either quotes and with any space around its equals sign (XML 1.0, 2.3 and 3.1). */
const ATTRIBUTE = /\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** The value of the attribute `name` as written (undefined when there is none). */
function valueOf(attrs: string, name: string): string | undefined {
  for (const m of attrs.matchAll(ATTRIBUTE)) if (m[1] === name) return m[2] ?? m[3];
  return undefined;
}

/** What a text's attributes say of `name`, in its style (which counts over an attribute) or as an attribute in either quotes, and the attributes without it. */
function takeSaid(attrs: string, name: 'direction' | 'unicode-bidi' | 'text-anchor'): [string | undefined, string] {
  let own: string | undefined, styled: string | undefined;
  const rest = attrs.replace(ATTRIBUTE, (all, key: string, a?: string, b?: string) => {
    const v = a ?? b ?? '';
    if (key === name) { own = v.trim().toLowerCase(); return ''; }
    if (key !== 'style') return all;
    const kept = v.split(';').filter((d) => {
      const [k, ...said] = d.split(':');
      if (k.trim().toLowerCase() !== name) return true;
      styled = said.join(':').replace(/!\s*important/i, '').trim().toLowerCase();
      return false;
    });
    return styled === undefined ? all : ` style=${a !== undefined ? '"' : "'"}${kept.join(';')}${a !== undefined ? '"' : "'"}`;
  });
  return [styled ?? own, rest];
}

/** Whether a text's attributes give a place for each of its letters (a list in x or dx). */
const hasPlaces = (attrs: string) => ['x', 'dx'].some((k) => /\d[\s,]+[-+.\d]/.test(valueOf(attrs, k) ?? ''));
/** Where a text stands (its x): a number and its unit, 0 when it is neither. Written once for each of its runs, so never as long as the file has it. */
function placeOf(attrs: string): string {
  // (SVG 1.1, 4.2: a coordinate is a number, with a unit or a percent sign after it)
  const m = /^\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)(em|ex|px|in|cm|mm|pt|pc|%)?\s*$/i.exec(unescape(valueOf(attrs, 'x') ?? '0'));
  const v = m ? Number(m[1]) : NaN;
  return Number.isFinite(v) ? `${v}${m![2] ?? ''}` : '0';
}

/**
 * A text's direction said in the text itself, as resvg reads neither `direction` nor `unicode-bidi`: it orders
 * right-to-left letters afresh, so a text svg.ts writes in the order its letters are seen came out with them
 * back to front, and one an EMF gives as it is written ran the wrong way from its anchor. The Unicode
 * Bidirectional Algorithm's own marks (UAX #9, 2.1 to 2.3) do the same: U+202D and U+202E keep the order
 * given, U+202A and U+202B run the text left to right or right to left, each closed by U+202C. The text as a whole then
 * counts as left to right, so its anchor's start and end change places when it ran right to left.
 * A text with a place for each letter needs none (and a mark would take a letter's place).
 */
function bidiMarks(attrs: string): { attrs: string; open: string; close: string; rtl: boolean; forced: boolean } {
  const [dir, noDir] = takeSaid(attrs, 'direction'), [bidi, noBidi] = takeSaid(noDir, 'unicode-bidi');
  const rtl = dir === 'rtl', forced = /override$/.test(bidi ?? '');
  if ((!rtl && !forced) || hasPlaces(attrs)) return { attrs, open: '', close: '', rtl, forced };
  let out = noBidi;
  if (rtl) {
    const [said, noAnchor] = takeSaid(out, 'text-anchor');
    // (only a word SVG has for it, as it is written back; any other counts as not said)
    const anchor = said === 'middle' || said === 'end' ? said : 'start';
    out = noAnchor + (anchor === 'end' ? '' : ` text-anchor="${anchor === 'start' ? 'end' : anchor}"`);
  }
  return { attrs: out, open: forced ? (rtl ? '\u202E' : '\u202D') : '\u202B', close: '\u202C', rtl, forced };
}

/**
 * Whether a font may make one glyph of two of a text's characters, or two of one: accents (of their own or in a letter),
 * Arabic, and the Latin letters fonts join (ff, fi, ti in Carlito).
 */
function mayJoin(text: string): boolean {
  return /\p{M}|\p{Script=Arabic}|--|IJ|[fgit][bfhijklt]/u.test(text.normalize('NFD'));
}

/** How wide a run is in its font, for a letter size of 1 (letter pairs closer together where the font's are known: font-measure.ts). */
function runWidth(r: { face: Face; text: string }, kern: (a: string, b: string) => number): number {
  let w = 0, prev = '';
  for (const ch of r.text) {
    if (MARK.test(ch) || /\p{Default_Ignorable_Code_Point}/u.test(ch)) continue;
    w += r.face.font.width(r.face.font.glyph(ch.codePointAt(0)!)) / 1000 + (prev ? kern(prev, ch) : 0);
    prev = ch;
  }
  return w;
}

/**
 * A text's runs, each with a place of its own. resvg shapes a whole text once in each font its runs name and puts the
 * glyphs together one by one, so where two of the fonts make a different number of glyphs of it (Arabic, a letter
 * and its accent, "ffi" in Carlito) it draws nothing at all. A run with an x is shaped alone. The runs are in the order
 * they are seen, each kept in that order (U+202D to U+202C); the places are counted in letter sizes from the text's own, as its
 * size may come from what it is in.
 */
function placedRuns(runs: { face: Face; text: string }[], attrs: string, kern: (a: string, b: string) => number): string {
  const at = placeOf(attrs);
  const widths = runs.map((r) => runWidth(r, kern)), total = widths.reduce((a, b) => a + b, 0);
  const [anchor] = takeSaid(attrs, 'text-anchor');
  let to = anchor === 'end' ? -total : anchor === 'middle' ? -total / 2 : 0;
  return runs.map((r, i) => {
    const dx = to;
    to += widths[i];
    return `<tspan x="${at}" dx="${Math.round(dx * 1e4) / 1e4}em" style="text-anchor:start" font-family="${attr(r.face.family)}">\u202D${escape(r.text)}\u202C</tspan>`;
  }).join('');
}

/** An SVG picture with each text cut into runs of the font files that have their characters. */
export interface FittedSvg {
  svg: string;
  /** The font files the picture uses, renamed, for resvg. */
  fonts: Uint8Array[];
  /** The family to fall back on when nothing else is named. */
  defaultFamily: string;
  /** Characters no font here has (drawn as an empty box). */
  missing: string[];
}

/** Give each text of an SVG picture (as svg.ts writes it) the font files that have its characters. */
export function fitFonts(svg: string): FittedSvg {
  const used = new Map<string, Face>();
  const missing = new Set<string>();
  // (accents looked for and not found, with the fonts they were looked for in: another text's font may have one)
  const lacked = new Set<string>();
  const plainRegular = familyFaces('arimo', false, false);
  // (keyed as the faces used below are, so a face is given to resvg once)
  for (const f of plainRegular.slice(0, 1)) used.set(f.family + '|' + f.font.postScriptName, f);
  const fit = (src: string, depth: number): string => {
    const out = fitTexts(fitPieces(src));
    // (a picture inside the picture, such as an EMF turned into SVG: its text gets its fonts too)
    return depth > 2 ? out : out.replace(/\bhref="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]*)"/g, (all, b64: string) => {
      try { return `href="data:image/svg+xml;base64,${Buffer.from(fit(Buffer.from(b64, 'base64').toString('utf8'), depth + 1)).toString('base64')}"`; } catch { return all; }
    });
  };
  const fitTexts = (src: string): string => src.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (_all, given: string, body: string) => {
    const { attrs, open, close, rtl, forced } = bidiMarks(given);
    const fam = valueOf(attrs, 'font-family') ?? '';
    // (single- or double-quoted, as svg.ts and the EMF and object pictures write it)
    const first = firstFamilyOf(unescape(fam)) || 'Arial';
    const bold = /^(bold|[6-9]00)$/.test(valueOf(attrs, 'font-weight') ?? ''), italic = /^(italic|oblique)$/.test(valueOf(attrs, 'font-style') ?? '');
    const pkg = packageOf(first);
    const own = familyFaces(pkg, bold, italic);
    const plain = pkg === 'arimo' ? [] : familyFaces('arimo', bold, italic);
    // (Wingdings' letters are its signs: as the PDF does, they are put as the Unicode characters they show)
    const text = symbolFontText(unescape(body), first);
    const kana = hasKana(text);
    const inFonts = `${pkg}|${bold}|${italic}|${kana}|`;
    const cut = (text: string) => {
      const runs: { face: Face; text: string }[] = [];
      for (const ch of text) {
        const c = ch.codePointAt(0)!;
        const last = runs[runs.length - 1];
        let pick: Face | undefined;
        // (an accent already found missing isn't looked for again: it goes with its letter, an empty box)
        if (last && (FOLLOWS.test(ch) || (MARK.test(ch) && (last.face.font.glyph(c) || lacked.has(inFonts + ch))))) pick = last.face;
        else {
          for (const f of candidates(own, plain, ch, kana)) if (f.font.glyph(c)) { pick = f; break; }
          if (!pick) {
            if (!FOLLOWS.test(ch)) { missing.add(ch); lacked.add(inFonts + ch); }
            pick = last?.face ?? own[0] ?? plain[0];
          }
        }
        if (!pick) continue;
        used.set(pick.family + '|' + pick.font.postScriptName, pick);
        if (last && last.face.family === pick.family) last.text += ch;
        else runs.push({ face: pick, text: ch });
      }
      return runs;
    };
    const runs = cut(text);
    const rest = attrs.replace(ATTRIBUTE, (all, key: string) => (key === 'font-family' ? '' : all));
    // (a text with a place for each letter is shaped a letter at a time already; one moved by dx is left as it is)
    if (runs.length > 1 && !hasPlaces(attrs) && valueOf(attrs, 'dx') === undefined && mayJoin(text)) {
      const chars = [...text], none = chars.map(() => 0);
      const seen = forced ? (rtl ? forcedRtlText(text) : shapeArabic(chars, none).chars.join('')) : visualText(text, none, rtl).text;
      const placed = cut(seen), kind = pkg === 'arimo' ? 'sans' : pkg === 'tinos' ? 'serif' : null;
      const kern = (a: string, b: string) => (kind ? kernUnits(a, b, kind, bold, italic) / UNITS_PER_EM : 0);
      return `<text${rest} font-family="${attr(placed[0].face.family)}">${placedRuns(placed, attrs, kern)}</text>`;
    }
    if (runs.length) { runs[0].text = open + runs[0].text; runs[runs.length - 1].text += close; }
    if (runs.length <= 1) return `<text${rest} font-family="${attr(runs[0]?.face.family ?? own[0]?.family ?? 'Chemweave arimo latin')}">${escape(runs[0]?.text ?? text)}</text>`;
    return `<text${rest} font-family="${attr(runs[0].face.family)}">${runs.map((r) => `<tspan font-family="${attr(r.face.family)}">${escape(r.text)}</tspan>`).join('')}</text>`;
  });
  /** The same for each piece of a text in pieces with fonts of their own, as the picture of an embedded workbook has them. */
  const fitPieces = (src: string): string => src.replace(/<text\b([^>]*)>((?:<tspan\b[^>]*>[^<]*<\/tspan>)+)<\/text>/g, (_all, given: string, body: string) => {
    const look = ['font-weight', 'font-style'].map((k) => [k, valueOf(given, k)] as const);
    return `<text${given}>${body.replace(/<tspan\b([^>]*)>([^<]*)<\/tspan>/g, (piece, attrs: string, text: string) => {
      if (valueOf(attrs, 'font-family') === undefined || !text) return piece;
      const from = look.map(([k, v]) => (v !== undefined && valueOf(attrs, k) === undefined ? ` ${k}="${attr(v)}"` : '')).join('');
      // (dx: the pieces stay in the line, one after another, with no places of their own)
      return fitTexts(`<text${attrs}${from}${valueOf(attrs, 'dx') === undefined ? ' dx="0"' : ''}>${text}</text>`).replace(/^<text\b/, '<tspan').replace(/<\/text>$/, '</tspan>');
    })}</text>`;
  });
  // (bold and italic faces of a file share its name, and resvg picks between them by the text's weight and style)
  return { svg: fit(svg, 0), fonts: [...used.values()].map((f) => f.data), defaultFamily: plainRegular[0]?.family ?? 'Chemweave arimo latin', missing: [...missing] };
}

/**
 * A TrueType file under another family name: its 'name' table replaced by one that says only
 * the family, the style (kept), the full name and the PostScript name (Windows Unicode English
 * records, which resvg's font list reads). The table goes at the end and the directory points at it.
 */
export function renamed(ttf: Uint8Array, family: string): Uint8Array {
  const v = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
  const n = v.getUint16(4);
  let entry = -1;
  for (let i = 0; i < n; i++) {
    const d = 12 + i * 16;
    if (String.fromCharCode(ttf[d], ttf[d + 1], ttf[d + 2], ttf[d + 3]) === 'name') entry = d;
  }
  if (entry < 0) throw new Error('Font has no name table');
  const style = fontInfo(ttf).style || 'Regular';
  const ps = `${family}-${style}`.replace(/[^A-Za-z0-9-]/g, '');
  const records: [number, string][] = [[1, family], [2, style], [4, `${family} ${style}`], [6, ps], [16, family], [17, style]];
  const strings = records.map(([, s]) => s);
  const head = 6 + records.length * 12;
  const size = head + strings.reduce((a, s) => a + s.length * 2, 0);
  const table = new Uint8Array(size);
  const t = new DataView(table.buffer);
  t.setUint16(0, 0);
  t.setUint16(2, records.length);
  t.setUint16(4, head);
  let off = 0;
  records.forEach(([id, s], i) => {
    const r = 6 + i * 12;
    t.setUint16(r, 3); t.setUint16(r + 2, 1); t.setUint16(r + 4, 0x409); t.setUint16(r + 6, id);
    t.setUint16(r + 8, s.length * 2); t.setUint16(r + 10, off);
    for (let k = 0; k < s.length; k++) t.setUint16(head + off + k * 2, s.charCodeAt(k));
    off += s.length * 2;
  });
  const start = (ttf.length + 3) & ~3;
  const out = new Uint8Array(start + ((size + 3) & ~3));
  out.set(ttf);
  out.set(table, start);
  const o = new DataView(out.buffer);
  let sum = 0;
  for (let k = 0; k < size; k += 4) sum = (sum + o.getUint32(start + k)) >>> 0;
  o.setUint32(entry + 4, sum);
  o.setUint32(entry + 8, start);
  o.setUint32(entry + 12, size);
  return out;
}

/** The first family a CSS font list names, unquoted. */
function firstFamilyOf(font: string): string {
  const m = /^\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|([^,\s][^,]*))/.exec(font);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/\\(.)/g, '$1').trim();
}

/**
 * How wide text is for a PNG made here: in the font it will be drawn in. Arial's letters (and the
 * default font's) have the published widths a picture always uses; any other font is drawn in its
 * free stand-in (Tinos, Cousine...), so its widths are the stand-in's, as the browser would measure
 * them with the real font (they match: png.ts). A letter its stand-in lacks is Arial's width.
 */
export const cliMeasure: TextMeasure = (text, size, font, style) => {
  const pkg = packageOf(firstFamilyOf(font) || 'Arial');
  if (pkg === 'arimo') return pictureMeasure(text, size, font, style);
  const faces = familyFaces(pkg, /bold/.test(style), /italic|oblique/.test(style));
  if (!faces.length) return pictureMeasure(text, size, font, style);
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    const f = faces.find((x) => x.font.glyph(c));
    w += f ? (f.font.width(f.font.glyph(c)) / 1000) * size : arialWidth(ch, size, /bold/.test(style));
  }
  return w;
};

/**
 * The faces of a font that comes with the app, for putting inside saved Word and PowerPoint files,
 * as the app's own bundledFaces gives them (font-list.ts), read from the fonts beside the command line.
 */
export const cliBundledFaces: FontSource = (family) => bundledFacesFrom(family, async (pkg, file) => {
  const path = pkgPath(pkg, `files/${file}`);
  return existsSync(path) ? new Uint8Array(readFileSync(path)) : null;
});
