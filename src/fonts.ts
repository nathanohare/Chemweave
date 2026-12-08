// The fonts in every font box: free fonts that come with the app (all from Google Fonts, under
// the SIL Open Font License, packaged by Fontsource), grouped as Sans, Serif, Poster and
// Monospace, then the usual fonts on this computer (Arial, Calibri…), folded away until opened.
// Any other installed font can still be typed in.
//
// Only the Latin, Latin-extended and Greek letters of each are bundled (in regular and bold,
// upright and italic where the font has them); the screen loads a file only when it is used.

import { woffToSfnt, type FontSource } from './io/font-embed';
import type { PdfFontSource } from './io/pdf-fonts';
import { FALLBACK_PACKAGES, fallbackFamily, fallbackPicks, type FallbackFamily, type PdfFallbackSource } from './io/pdf-fallback';
import { STAND_IN_FONTS, standInFont, useEmbeddedFont } from './text/font-standins';

export { BUNDLED_GROUPS, SYSTEM_FONTS, FONT_GROUPS, isBundled, packageName, type FontGroup } from './font-list';
import { isBundled, packageName, BUNDLED_GROUPS, FONT_GROUPS, bundledFacesFrom } from './font-list';

// Unicode ranges of the subsets, as Fontsource gives them.
const RANGES: Record<string, string> = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  'latin-ext': 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF',
  greek: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF',
};

/** One bundled file: "…/files/inter-latin-ext-700-italic.woff2" → its family, subset, weight and style. */
export function readFontFile(path: string): { pkg: string; subset: string; weight: number; style: 'normal' | 'italic' } | null {
  const m = /@fontsource\/([a-z0-9-]+)\/files\/\1-(latin-ext|latin|greek)-(400|700)-(normal|italic)\.woff2?$/.exec(path);
  return m ? { pkg: m[1], subset: m[2], weight: Number(m[3]), style: m[4] as 'normal' | 'italic' } : null;
}

// the bundled files (Vite copies the ones listed and gives each its address; the Noto fallback fonts' are their own, below)
const FILES = import.meta.glob(['/node_modules/@fontsource/*/files/*-{latin,latin-ext,greek}-{400,700}-{normal,italic}.woff2', '!/node_modules/@fontsource/noto-sans-*/**'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const WOFF = import.meta.glob(['/node_modules/@fontsource/*/files/*-{latin,latin-ext,greek}-{400,700}-{normal,italic}.woff', '!/node_modules/@fontsource/noto-sans-*/**'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;

let registered = false;
let fontsChanged: (() => void) | null = null;

/** Tell the page about the bundled fonts (each file loads when text first uses it). `changed` runs when files have loaded. */
export function registerBundledFonts(changed: () => void): void {
  if (registered || typeof FontFace === 'undefined') return;
  registered = true;
  fontsChanged = changed;
  const family = new Map<string, string>();
  for (const g of BUNDLED_GROUPS) for (const f of g.fonts) family.set(packageName(f), f);
  // (and the stand-ins for Calibri, Cambria, Arial, Times and Courier, used where those are missing)
  for (const f of STAND_IN_FONTS) family.set(packageName(f), f);
  for (const [path, url] of Object.entries(FILES)) {
    const f = readFontFile(path);
    const name = f && family.get(f.pkg);
    if (!f || !name) continue;
    document.fonts.add(new FontFace(name, `url(${url}) format('woff2')`, { weight: String(f.weight), style: f.style, unicodeRange: RANGES[f.subset], display: 'swap' }));
  }
  document.fonts.addEventListener('loadingdone', () => changed());
}

/** One face of a font embedded in a document: its weight and style and its TrueType bytes. */
export interface EmbeddedFace { bold: boolean; italic: boolean; data: Uint8Array }

/** A copy of a font loaded under its alias: its faces, by "bold|italic", with a hash of each one's bytes. */
interface LoadedCopy { alias: string; faces: Map<string, { hash: string; data: Uint8Array }> }

/** The copies of each embedded font loaded so far, by lower-case family name, oldest first. */
const embeddedCopies = new Map<string, LoadedCopy[]>();

/**
 * Copies of one font kept at most: each document with a subset of its own adds one, so a long
 * session of opening documents doesn't fill the font list. A document past these shows its text
 * from the copies already loaded, then the stand-in.
 */
export const MAX_EMBEDDED_COPIES = 8;

/** A short hash of a font's bytes (FNV-1a and the length), to tell two documents' subsets apart quickly. */
function bytesHash(data: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) h = Math.imul(h ^ data[i], 0x01000193);
  return `${(h >>> 0).toString(16)}:${data.length}`;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * The faces of a font embedded in one Word document, for showing it on a computer without that
 * font: loaded under a name of their own ("Calibri (embedded)"), which comes after the font
 * itself, so an installed copy is still used first. Fonts that forbid it never get here
 * (embeddable()). Word embeds only the letters a document uses, so another document's copy of the
 * same font (another subset) is loaded under a name of its own ("Calibri (embedded 2)") rather
 * than skipped: every copy is in the font list, and each letter comes from a copy that has it
 * (#741). All of one document's faces go under one name, so its bold text finds its own bold face;
 * a name is used again only when every face the document has is already under it, byte for byte.
 */
export function registerEmbeddedFonts(family: string, faces: EmbeddedFace[]): void {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !faces.length) return;
  const name = family.trim();
  const own = new Map<string, { hash: string; data: Uint8Array }>();
  for (const f of faces) {
    const k = `${f.bold}|${f.italic}`;
    if (!own.has(k)) own.set(k, { hash: bytesHash(f.data), data: f.data });
  }
  const copies = embeddedCopies.get(name.toLowerCase()) ?? [];
  // (the hash only rules copies out quickly: two different fonts can share one, so the bytes decide)
  const holds = (c: LoadedCopy) => [...own].every(([k, f]) => {
    const had = c.faces.get(k);
    return !!had && had.hash === f.hash && sameBytes(had.data, f.data);
  });
  const same = copies.find(holds);
  if (same) { useEmbeddedFont(name, same.alias); return; }
  if (copies.length >= MAX_EMBEDDED_COPIES) return;
  const copy: LoadedCopy = { alias: copies.length ? `${name} (embedded ${copies.length + 1})` : `${name} (embedded)`, faces: own };
  let added = false;
  for (const [k, f] of own) {
    const [bold, italic] = k.split('|').map((v) => v === 'true');
    try {
      const face = new FontFace(copy.alias, f.data.slice().buffer, { weight: bold ? '700' : '400', style: italic ? 'italic' : 'normal' });
      document.fonts.add(face);
      added = true;
      void face.load().then(() => fontsChanged?.(), () => { /* a font the browser can't read is left out */ });
    } catch { /* left out */ }
  }
  // (a copy none of whose faces could be added takes no place among the copies, so no later document is sent to it)
  if (!added) return;
  copies.push(copy);
  embeddedCopies.set(name.toLowerCase(), copies);
  useEmbeddedFont(name, copy.alias);
}

/** The bundled Latin file of a font (WOFF, which can be turned into the TrueType that Word and PowerPoint embed). */
export function bundledFontUrl(family: string, bold: boolean, italic: boolean): string | null {
  const pkg = packageName(family);
  return woffUrl(pkg, `${pkg}-latin-${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}.woff`);
}

/** The bundled WOFF file `file` of the package `pkg`, or null. */
function woffUrl(pkg: string, file: string): string | null {
  for (const [path, url] of Object.entries(WOFF)) if (path.endsWith('/' + file) && path.includes(`/@fontsource/${pkg}/`)) return url;
  return null;
}

/** The shared list of fonts for every font box (`list="ci-fonts"`), grouped. */
export function installFontList(): void {
  if (document.getElementById('ci-fonts')) return;
  const list = document.createElement('datalist');
  list.id = 'ci-fonts';
  for (const g of FONT_GROUPS) {
    for (const f of g.fonts) {
      const o = new Option(f);
      o.dataset.group = g.name;
      if (g.folded) o.dataset.folded = 'true';
      list.append(o);
    }
  }
  document.body.append(list);
}

/** The faces of a bundled font as TrueType, for putting inside saved Word and PowerPoint files (none for other fonts). */
export const bundledFaces: FontSource = (family) => bundledFacesFrom(family, async (pkg, file) => {
  const url = woffUrl(pkg, file);
  return url ? new Uint8Array(await (await fetch(url)).arrayBuffer()) : null;
});

/** The free font a PDF uses for a family the app doesn't ship: same letter widths as Calibri, Cambria, Arial, Times New Roman or Courier New. */
export function pdfStandIn(family: string): string {
  return isBundled(family) ? family : standInFont(family);
}

/** The bundled files (Latin, then Latin-extended, then Greek) of a face, nearest weight and style first. */
export function pdfFontUrls(family: string, bold: boolean, italic: boolean): string[] {
  const pkg = packageName(pdfStandIn(family));
  const pick = (b: boolean, i: boolean) => ['latin', 'latin-ext', 'greek']
    .map((sub) => Object.entries(WOFF).find(([path]) => path.endsWith(`/@fontsource/${pkg}/files/${pkg}-${sub}-${b ? 700 : 400}-${i ? 'italic' : 'normal'}.woff`))?.[1])
    .filter((u): u is string => !!u);
  // a font without a bold or italic face uses the one it has
  for (const [b, i] of [[bold, italic], [false, italic], [bold, false], [false, false]] as const) {
    const urls = pick(b, i);
    if (urls.length) return urls;
  }
  return [];
}

// the fallback fonts' own script's files (regular only: pdf-fallback.ts) and the characters each
// holds (read on the first PDF that needs one, so they don't load with the app)
const FALLBACK_WOFF = import.meta.glob([
  '/node_modules/@fontsource/noto-sans-hebrew/files/noto-sans-hebrew-hebrew-400-normal.woff',
  '/node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff',
  '/node_modules/@fontsource/noto-sans-symbols-2/files/noto-sans-symbols-2-{symbols,math}-400-normal.woff',
  '/node_modules/@fontsource/noto-sans-symbols/files/noto-sans-symbols-symbols-400-normal.woff',
  '/node_modules/@fontsource/noto-sans-sc/files/noto-sans-sc-[0-9]*-400-normal.woff',
  '/node_modules/@fontsource/noto-sans-jp/files/noto-sans-jp-[0-9]*-400-normal.woff',
], { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const FALLBACK_RANGES = import.meta.glob('/node_modules/@fontsource/{noto-sans-hebrew,noto-sans-arabic,noto-sans-symbols-2,noto-sans-symbols,noto-sans-sc,noto-sans-jp}/unicode.json', { import: 'default' }) as Record<string, () => Promise<Record<string, string>>>;
let fallbackFamilies: Promise<FallbackFamily[]> | null = null;

/** Font files that may draw a character a PDF's text can't draw with its own fonts (Chinese, Japanese, Hebrew, Arabic, symbols). */
export const pdfFallbackFonts: PdfFallbackSource = async (ch, text) => {
  if (!fallbackFamilies) {
    const made = Promise.all(FALLBACK_PACKAGES.map(async (pkg) => {
      const load = Object.entries(FALLBACK_RANGES).find(([path]) => path.includes(`/@fontsource/${pkg}/`))?.[1];
      return load ? [fallbackFamily(pkg, await load())] : [];
    })).then((x) => x.flat());
    fallbackFamilies = made;
    // a package that failed to load (a chunk fetch that failed) isn't kept: the next PDF tries again
    made.catch(() => { if (fallbackFamilies === made) fallbackFamilies = null; });
  }
  return fallbackPicks(await fallbackFamilies, [ch], text).flatMap(({ pkg, subset }) => {
    const url = Object.entries(FALLBACK_WOFF).find(([path]) => path.endsWith(`/@fontsource/${pkg}/files/${pkg}-${subset}-400-normal.woff`))?.[1];
    return url ? [{ key: url, load: async () => woffToSfnt(new Uint8Array(await (await fetch(url)).arrayBuffer())) }] : [];
  });
};

/** Font files for PDF export: every face as TrueType, Symbol left to the reader's own. */
export const pdfFonts: PdfFontSource = async (family, bold, italic) => {
  if (/^symbol$/i.test(family.trim())) return [];
  return Promise.all(pdfFontUrls(family, bold, italic).map(async (url) => woffToSfnt(new Uint8Array(await (await fetch(url)).arrayBuffer()))));
};
