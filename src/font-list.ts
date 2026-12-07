// The free fonts that come with the app, as a plain list (no font files): the app's font boxes
// (fonts.ts) and the command line (src/cli/png-fonts.ts) both use it, so the fonts put inside saved
// Word and PowerPoint files are the same wherever the file is made.

import { woffToSfnt, type EmbedFace } from './io/font-embed';

export interface FontGroup {
  name: string;
  fonts: string[];
  /** Folded away in the list until opened. */
  folded?: boolean;
}

/** Fonts bundled with the app, by group (the names are the families as Google Fonts gives them). */
export const BUNDLED_GROUPS: FontGroup[] = [
  { name: 'Sans', fonts: ['Inter', 'Source Sans 3', 'IBM Plex Sans', 'Lato'] },
  { name: 'Serif', fonts: ['Source Serif 4', 'Merriweather', 'Libre Baskerville'] },
  { name: 'Poster', fonts: ['Montserrat', 'Oswald', 'Bebas Neue', 'Archivo Black', 'Barlow Condensed'] },
  { name: 'Monospace', fonts: ['JetBrains Mono', 'IBM Plex Mono'] },
];

/** Fonts usually on Windows and macOS: used when installed, never shipped. */
export const SYSTEM_FONTS = ['Arial', 'Helvetica', 'Calibri', 'Aptos', 'Cambria', 'Times New Roman', 'Georgia', 'Garamond', 'Palatino Linotype', 'Segoe UI', 'Verdana', 'Courier New', 'Symbol'];

export const FONT_GROUPS: FontGroup[] = [...BUNDLED_GROUPS, { name: 'On this computer', fonts: SYSTEM_FONTS, folded: true }];

/** Is this one of the fonts that come with the app (so it can go inside saved Office files)? */
export function isBundled(family: string): boolean {
  const f = family.trim().toLowerCase();
  return BUNDLED_GROUPS.some((g) => g.fonts.some((x) => x.toLowerCase() === f));
}

/** Fontsource's package name for a family ("Source Sans 3" → "source-sans-3"). */
export function packageName(family: string): string {
  return family.trim().toLowerCase().replace(/\s+/g, '-');
}

/**
 * The faces of a bundled font as TrueType, for putting inside saved Word and PowerPoint files (none
 * for other fonts): its Latin file in regular and bold, upright and italic where it has them, read
 * by `read` (null for a face the font hasn't got).
 */
export async function bundledFacesFrom(family: string, read: (pkg: string, file: string) => Promise<Uint8Array | null>): Promise<EmbedFace[]> {
  if (!isBundled(family)) return [];
  const pkg = packageName(family);
  const out: EmbedFace[] = [];
  for (const [bold, italic] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    const bytes = await read(pkg, `${pkg}-latin-${bold ? 700 : 400}-${italic ? 'italic' : 'normal'}.woff`);
    if (bytes) out.push({ bold, italic, data: woffToSfnt(bytes) });
  }
  return out;
}
