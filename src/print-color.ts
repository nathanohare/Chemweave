// File > Print > Color, Grayscale or Pure Black and White, applied to the pages' own markup (SVG
// and HTML), so lines and text stay sharp: a CSS filter would make the browser print the page as a
// picture. Pictures in the pages are made gray separately (print-pictures.ts).
//
// Grayscale: each color its luminance, by the Rec. 709 weights (ITU-R BT.709-6, item 3.2), as gray.
// Pure Black and White, as PowerPoint's: text and lines black; fills black when dark (a wedge bond,
// an arrowhead, a dark shape) and white when light, so what was drawn on a light fill still shows.
// A wedge or bold bond, an arrowhead and a symbol are fills too, but are lines to the reader: marked
// data-ink (render/svg.ts), they print black whatever their color.
// A light fill made white is marked data-tint, for the white bonds that showed on it. An orbital's light
// phase with no outline (data-edge, render/svg.ts) gets a black one, or it would be gone. A light outline of a
// shape is marked data-ink="line": black like any line, but white where it is on something dark (ui/print-ink.ts).
// In Color and Grayscale nothing needs those marks, and they are left out.
// Words on a dark fill are seen to once the page is laid out (ui/print-ink.ts).

import type { ColorMode } from './print-job';
import { colorChannels } from './render/css-color';

type Rgba = { r: number; g: number; b: number; a: number | null };

function parseColor(s: string): Rgba | null {
  const c = colorChannels(s);
  return c && s.trim().toLowerCase() !== 'transparent' ? { r: c[0], g: c[1], b: c[2], a: c[3] < 1 ? c[3] : null } : null;
}

/** Luminance 0 (black) to 1 (white), from sRGB values (Rec. 709 weights). */
const luma = (c: Rgba) => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;

const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0');
function writeColor(v: number, a: number | null): string {
  const g = hex2(v);
  if (a === null || a >= 1) return `#${g}${g}${g}`;
  return `rgba(${Math.round(v)},${Math.round(v)},${Math.round(v)},${+a.toFixed(3)})`;
}

/** What a color is painting: text, a line (stroke, border) or a fill (a shape, a background). */
export type Paint = 'text' | 'line' | 'fill';

/** One color as printed in the mode (the same text when it isn't a color this knows). */
export function printColor(value: string, mode: ColorMode, paint: Paint): string {
  if (mode === 'color') return value;
  const c = parseColor(value);
  if (!c) return value;
  const L = luma(c);
  if (mode === 'gray') return writeColor(L * 255, c.a);
  // a see-through color stays see-through, in black or white
  if (paint === 'fill') return writeColor(L < 0.5 ? 0 : 255, c.a);
  // (only white itself, on a dark fill, stays white: yellow text would be lost on white paper)
  return writeColor(L > 0.97 ? 255 : 0, c.a);
}

/** A light color that prints white in Pure Black and White, though white bonds and arrows show on it in color. */
function isTint(v: string): boolean {
  const c = parseColor(v);
  return !!c && luma(c) >= 0.5 && luma(c) <= 0.97;
}
/** A light color, however pale, but not white itself. */
function isPale(v: string): boolean {
  const c = parseColor(v);
  return !!c && luma(c) >= 0.5 && luma(c) < 0.999;
}

/** Whether a style attribute paints a light color behind something (a cell's or a box's background). */
function lightInCss(css: string): boolean {
  const last = [...css.matchAll(/(?:^|;)\s*(?:background(?:-color)?|fill)\s*:\s*([^;\s][^;]*)/gi)].pop();
  return !!last && (last[1].match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl)a?\([^)]*\)|\b[a-z]+\b/gi) ?? []).some(isTint);
}

const OUTLINED = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
/** Whether a tag is an SVG shape with an outline (or a line) in a light color or white. */
function lightOutline(name: string, attrs: string): boolean {
  if (!OUTLINED.has(name.toLowerCase())) return false;
  // (a style attribute's is over the shape's own)
  const css = [...(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs)?.slice(1).find(Boolean) ?? '').matchAll(/(?:^|;)\s*stroke\s*:\s*([^;]*)/gi)].pop()?.[1];
  const c = parseColor((css ?? /\sstroke\s*=\s*["']([^"']*)["']/.exec(attrs)?.[1] ?? '').replace(/!important\s*$/i, '').trim());
  return !!c && luma(c) >= 0.5;
}

/** Every color in a value ("1px solid red", "#f00", "rgb(1, 2, 3)"), each changed; url(…) references kept. */
function recolorValue(v: string, mode: ColorMode, paint: Paint): string {
  return v.replace(/url\([^)]*\)|#[0-9a-f]{3,8}\b|(?:rgb|hsl)a?\([^)]*\)|\b[a-z]+\b/gi, (tok) => (/^url\(/i.test(tok) ? tok : printColor(tok, mode, paint)));
}

const CSS_PAINT: Record<string, Paint> = {
  color: 'text', fill: 'fill', stroke: 'line', 'stop-color': 'fill', 'flood-color': 'fill', 'lighting-color': 'fill',
  background: 'fill', 'background-color': 'fill', 'outline-color': 'line', 'text-decoration-color': 'line', 'caret-color': 'line',
  'column-rule-color': 'line',
};
const paintOfCss = (prop: string): Paint | null => CSS_PAINT[prop] ?? (/^border(-[a-z]+)*$/.test(prop) && !/(width|style|radius|collapse|spacing|image)/.test(prop) ? 'line' : null);

/** CSS declarations (a style attribute's or a style sheet's) with their colors changed. */
function recolorCss(css: string, mode: ColorMode, text: boolean): string {
  return css.replace(/(^|[;{\s])([a-z-]+)(\s*:\s*)([^;}\s][^;}]*)/gi, (all, pre: string, prop: string, colon: string, value: string) => {
    const name = prop.toLowerCase();
    let p = paintOfCss(name);
    if (!p) return all;
    if (p === 'fill' && name === 'fill' && text) p = 'text';
    return `${pre}${prop}${colon}${recolorValue(value, mode, p)}`;
  });
}

const ATTR_PAINT: Record<string, Paint> = { fill: 'fill', stroke: 'line', 'stop-color': 'fill', 'flood-color': 'fill', 'lighting-color': 'fill', color: 'text', bgcolor: 'fill' };
const TEXT_TAGS = new Set(['text', 'tspan', 'textpath']);

/**
 * Pages (SVG or HTML markup) with their colors as printed in Grayscale or Pure Black and White:
 * the color attributes of every tag, its style attribute and style sheets. Text between tags
 * (the words of a page) is never touched.
 * `own`: false for a picture's own markup, whose attributes are not the marks this app's pages have.
 */
export function recolorMarkup(html: string, mode: ColorMode, own = true): string {
  if (own && mode !== 'bw' && html.includes(' data-')) html = html.replace(/<path\b[^>]*>/g, (tag) => (/ data-edge="[^"1]/.test(tag) ? '' : tag.replace(/ data-(?:ink|band|edge)="1"/g, '')));
  if (mode === 'color') return html;
  return html.replace(/<style\b[^>]*>[\s\S]*?<\/style>|<([a-zA-Z][\w:-]*)(\s[^>]*)?>/g, (tag: string, name: string | undefined, attrs: string | undefined) => {
    if (!name) {
      const open = tag.indexOf('>') + 1, close = tag.lastIndexOf('<');
      return tag.slice(0, open) + recolorCss(tag.slice(open, close), mode, false) + tag.slice(close);
    }
    if (!attrs) return tag;
    const text = TEXT_TAGS.has(name.toLowerCase());
    const ink = /\sdata-ink=/.test(attrs);
    let tint = false;
    const out = attrs.replace(/(\s)([\w:-]+)(\s*=\s*)("([^"]*)"|'([^']*)')/g, (all, sp: string, an: string, eq: string, _q: string, dq: string | undefined, sq: string | undefined) => {
      const a = an.toLowerCase();
      const v = dq ?? sq ?? '';
      const quote = dq !== undefined ? '"' : "'";
      if (a === 'style' && mode === 'bw' && lightInCss(v)) tint = true;
      if (a === 'style') return `${sp}${an}${eq}${quote}${recolorCss(v, mode, text)}${quote}`;
      let p = ATTR_PAINT[a];
      if (!p) return all;
      if (p === 'fill' && a === 'fill' && text) p = 'text';
      if (p === 'fill' && ink) p = 'line';
      if (mode === 'bw' && p === 'fill' && a === 'fill' && isTint(v)) tint = true;
      return `${sp}${an}${eq}${quote}${recolorValue(v, mode, p)}${quote}`;
    });
    const line = mode === 'bw' && !ink && lightOutline(name, attrs);
    // (a gradient's outline says its two colors: render/svg.ts; white at one end is lost on paper too)
    const shades = !own ? undefined : / data-edge="([^"]*)"/.exec(attrs)?.[1], pale = shades === '1' ? isPale(/\sfill="([^"]*)"/.exec(attrs)?.[1] ?? '') : !!shades?.split(';').some((v) => luma(parseColor(v) ?? { r: 0, g: 0, b: 0, a: null }) >= 0.5);
    const edge = pale ? ' stroke="#000000" stroke-width="0.75"' : '';
    return `<${name}${tint ? ' data-tint="1"' : ''}${edge}${line ? ' data-ink="line"' : ''}${out}>`;
  });
}
