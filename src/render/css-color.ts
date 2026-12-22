// CSS's colors: what is one (its grammar, CSS Color Module Level 4), its color names, and a
// color as its red, green, blue and alpha, for the checks that judge colors (File > Check Figure
// for Journal, preflight.ts).

/** CSS's 148 color names (CSS Color Module Level 4, "Named Colors"), each followed by its rrggbb. */
const NAMED_LIST =
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 ' +
  'blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e ' +
  'coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b ' +
  'darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 ' +
  'darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f ' +
  'darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 ' +
  'floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 ' +
  'green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c ' +
  'lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff ' +
  'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa ' +
  'lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 ' +
  'linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db ' +
  'mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 ' +
  'mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 ' +
  'orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 ' +
  'peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f ' +
  'royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 ' +
  'skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 ' +
  'thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 ';

/** Each of CSS's 148 color names (lower case) with its "#rrggbb". */
export const CSS_COLOR_NAMES: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  const w = NAMED_LIST.trim().split(' ');
  for (let i = 0; i + 1 < w.length; i += 2) m.set(w[i], '#' + w[i + 1]);
  return m;
})();

/**
 * The other words that are a color in CSS: transparent, currentcolor, the system colors and the
 * deprecated ones still read (CSS Color 4 §6.1, §6.2 and Appendix A, Word's HTML writes windowtext),
 * the CSS-wide keywords (CSS Values 4 §6.1), and none, for an SVG fill or stroke. In lower case.
 */
const COLOR_WORDS = new Set([
  'transparent', 'currentcolor', 'none', 'inherit', 'initial', 'unset', 'revert',
  'accentcolor', 'accentcolortext', 'activetext', 'buttonborder', 'buttonface', 'buttontext', 'canvas', 'canvastext', 'field', 'fieldtext',
  'graytext', 'highlight', 'highlighttext', 'linktext', 'mark', 'marktext', 'selecteditem', 'selecteditemtext', 'visitedtext',
  'activeborder', 'activecaption', 'appworkspace', 'background', 'buttonhighlight', 'buttonshadow', 'captiontext', 'inactiveborder',
  'inactivecaption', 'inactivecaptiontext', 'infobackground', 'infotext', 'menu', 'menutext', 'scrollbar', 'threeddarkshadow',
  'threedface', 'threedhighlight', 'threedlightshadow', 'threedshadow', 'window', 'windowframe', 'windowtext',
]);

/**
 * rgb() or rgba(), hsl() or hsla(), as CSS Color 4 writes them: three parts with spaces between
 * and "/ alpha" after, or with commas between; rgb()'s parts are numbers or percentages (with
 * commas, all three numbers or all three percentages, §5.1's legacy syntax), hsl()'s first part a
 * hue (a number or an angle, deg, grad, rad or turn) and its other two percentages (or, with
 * spaces, numbers too). An angle's unit goes on hsl()'s hue only.
 */
// (written out whole, as a literal. Its parts: a number, N, [+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?,
// read whole and one way only, its digits, then a point and digits after it (at least one: "1." is
// no number in CSS, CSS Syntax 3, "consume a number"), then an exponent; a
// percentage or not, N%?; a hue, N(?:deg|grad|rad|turn)?; or none in the space form; CSS's white
// space between the parts, [ \t\n\r\f] (CSS Syntax 3, "whitespace"), and no other: not Unicode's
// other spaces, as \s would take. Each part has its own separator, so the parts
// can't be split another way and a long text fails at once.)
const FUNCTION = /^(?:rgba?(?:\([ \t\n\r\f]*(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none)[ \t\n\r\f]+(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none)[ \t\n\r\f]+(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none)(?:[ \t\n\r\f]*\/[ \t\n\r\f]*(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none))?[ \t\n\r\f]*\)|\([ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?)?[ \t\n\r\f]*\)|\([ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%(?:[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?)?[ \t\n\r\f]*\))|hsla?(?:\([ \t\n\r\f]*(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:deg|grad|rad|turn)?|none)[ \t\n\r\f]+(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none)[ \t\n\r\f]+(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none)(?:[ \t\n\r\f]*\/[ \t\n\r\f]*(?:[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?|none))?[ \t\n\r\f]*\)|\([ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?(?:deg|grad|rad|turn)?[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%(?:[ \t\n\r\f]*,[ \t\n\r\f]*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%?)?[ \t\n\r\f]*\)))$/i;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** In lower case, ASCII letters only, as CSS compares its words (a Kelvin sign is no k). */
export const cssLower = (t: string): string => t.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** Whether `t` (trimmed, no longer than a color can be) is a CSS color as written. */
export function isCssColor(t: string): boolean {
  return HEX.test(t) || COLOR_WORDS.has(cssLower(t)) || CSS_COLOR_NAMES.has(cssLower(t)) || FUNCTION.test(t);
}

/**
 * A color as 0–255 red, green and blue and a 0–1 alpha: #rgb to #rrggbbaa, a color name,
 * transparent, rgb() or hsl() (CSS Color 4 §5.1, §7.1: a percentage is of 255, or of 1 for alpha,
 * none is 0, values past the range are taken at its end; an hsl() hue is in degrees unless it has
 * another unit). Null for anything else, or a color that depends on where it is (currentcolor, a
 * system color).
 */
export function colorChannels(c: string | undefined | null): [number, number, number, number] | null {
  if (!c || typeof c !== 'string') return null;
  const s = cssLower(c.trim());
  if (s.length > 200) return null;
  if (HEX.test(s)) {
    const d = s.slice(1);
    const h = d.length <= 4 ? d.split('').map((x) => x + x).join('') : d;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  if (s === 'transparent') return [0, 0, 0, 0];
  const named = CSS_COLOR_NAMES.get(s);
  if (named) return colorChannels(named);
  if (!FUNCTION.test(s)) return null;
  const parts = s.slice(s.indexOf('(') + 1, -1).split(/[ \t\n\r\f]*[,/][ \t\n\r\f]*|[ \t\n\r\f]+/).filter(Boolean);
  const clamp = (x: number, hi: number) => Math.min(hi, Math.max(0, x));
  const num = (x: string, full: number) => (x === 'none' ? 0 : x.endsWith('%') ? (parseFloat(x) / 100) * full : parseFloat(x));
  const a = parts[3] === undefined ? 1 : clamp(num(parts[3], 1), 1);
  if (s.startsWith('rgb')) {
    const [r, g, b] = parts.slice(0, 3).map((x) => clamp(num(x, 255), 255));
    return [r, g, b, a];
  }
  // (hsl to rgb, CSS Color 4 §7.1's hslToRgb)
  const hue = parts[0] === 'none' ? 0 : parseFloat(parts[0]) * (/turn$/.test(parts[0]) ? 360 : /grad$/.test(parts[0]) ? 0.9 : /rad$/.test(parts[0]) ? 180 / Math.PI : 1);
  const h = ((hue % 360) + 360) % 360;
  const sat = clamp(num(parts[1], 100), 100) / 100, light = clamp(num(parts[2], 100), 100) / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return (light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  const out: [number, number, number, number] = [f(0), f(8), f(4), a];
  // (a hue past what a number holds, hsl(1e999 100% 50%), is no hue: no channel can be had from it)
  return out.every(Number.isFinite) ? out : null;
}
