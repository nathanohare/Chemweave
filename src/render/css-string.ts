// A font name for an SVG font-family list, quoted so that any name works in it.

/**
 * Text for inside a quoted CSS string (a font name with an apostrophe, O'Brien Sans): CSS 2.1
 * §4.3.7 and §4.1.3: a quote or backslash goes in after a backslash, and a line break, which
 * would end the string, is written as its code (\a).
 */
export const cssString = (t: string): string => t.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r\n?|\n|\f/g, '\\a ');

/** A font family name as a quoted CSS string ('Times New Roman', 'O\'Brien Sans'). */
export const cssFamily = (t: string): string => `'${cssString(t)}'`;

/**
 * A colour for CSS or an SVG attribute, only when it is one (#rgb to #rrggbbaa, a name such as
 * red or none, or rgb()/hsl() with numbers): anything else, such as a colour from a file with a
 * quote, a semicolon or url( in it, is null, so it can't end the attribute or add a rule.
 */
export function safeColor(v: string | undefined | null): string | null {
  // (a value from a file may be no string at all)
  if (!v || typeof v !== 'string') return null;
  const t = v.trim();
  return /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d.,%\s/]+\))$/i.test(t) ? t : null;
}
