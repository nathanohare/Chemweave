// A chart's colors that are its file's theme's: worked out when it is read, and again when the theme is another.

import type { Chart } from '../sheet/chart';
import { SCHEME_ELEMENTS } from '../sheet/themes';
import { applyColorMods, themeColorHex } from './dml-color';
import { kids } from './ooxml';

/** How Office changes the six accents each time it has given all of them: how much of the brightness is kept, and what is added, in thousandths of a percent. */
export const COLOR_TURNS: readonly (readonly number[])[] = [[], [60000], [80000, 20000], [80000], [60000, 40000], [50000]];

/** A theme colour's name as a chart uses it (text and background) to the theme's own (dark 1, light 1…). */
const CHART_CLR_MAP: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };

/** The color of the theme a chart's background is, while it still is (Chart.themeGround): one picked here is a color of its own. */
export const groundScheme = (chart: Chart): string | undefined => (chart.themeGround && chart.themeGround.color === chart.background ? chart.themeGround.scheme : undefined);

/** The colors a file gives a chart from its theme (`theme`: hex without #), as they look there: the series' and trendlines', and the background's (`keep`: which stays the theme's, in a workbook). */
export function shownColors(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>, keep = false): void {
  /** What a color of the theme looks like, its changes as written: <a:lumMod val="75000"/>…. */
  const shown = (scheme: string): string | undefined => {
    const name = /^<a:schemeClr val="([^"]+)"/.exec(scheme)?.[1];
    const hex = name ? themeColorHex(theme, name, clrMap, CHART_CLR_MAP) : undefined;
    if (!hex) return undefined;
    const mods = [...scheme.slice(scheme.indexOf('>') + 1).matchAll(/<a:(\w+)(?: val="([^"]*)")?\/>/g)]
      .map((m) => ({ localName: m[1], getAttribute: (a: string) => (a === 'val' ? m[2] ?? null : null) }));
    return applyColorMods(hex, mods).toLowerCase();
  };
  for (const s of chart.series) for (const x of [s, s.fit]) {
    const color = x && !x.color && x.scheme ? shown(x.scheme) : undefined;
    if (color) x!.themeColor = color;
  }
  // (the background, and the ink that shows on it, as the color it is here: a chart moved to a file with another theme stays readable; white is what one without a color is)
  const kept = keep ? groundScheme(chart) : undefined, scheme = !chart.background && chart.backgroundScheme || kept, back = scheme ? shown(scheme) : undefined;
  delete chart.backgroundScheme;
  delete chart.themeGround;
  if (!scheme || !back) return;
  if (back !== '#ffffff') chart.background = back; else delete chart.background;
  // (a workbook's theme can be changed here: the background goes with it, as the series do)
  if (keep) chart.themeGround = { scheme, ...(chart.background ? { color: chart.background } : {}) };
}

/** One change to a color, as its element in a file says it. */
const change = (localName: string, val: number): Pick<Element, 'localName' | 'getAttribute'> => ({ localName, getAttribute: () => String(val) });
/**
 * A chart from an Office file shown in that file's theme (`theme`: its colours, hex
 * without #; text and background as tx1 and bg1 on dark 1 and light 1, not a master's own
 * mapping, unless `clrMap` is the slide's own: a dark variant's): series without a colour of their own take its accents, as Office gives them, and a
 * series in a theme colour (accent2 made darker) shows that colour (office sampler F-V-05). Those
 * are saved as the theme's colours (schemeClr), so the file still follows its theme.
 * `own`: the chart's own color map where its colors are named as the theme has them already (withMappedColors): only the series it leaves automatic go through it. (Not the palette, which is worked out again without it when the file is saved or its theme changed.)
 */
export function themeLook(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>, keep = false, own?: Record<string, string>): void {
  // (through the chart's own color map, or its slide's, as an accent it names goes)
  const mapped = (name: string, map = clrMap): string => (map && Object.hasOwn(map, name) && /^\w+$/.test(map[name]) ? map[name] : name);
  const accents = [1, 2, 3, 4, 5, 6].map((i) => theme[mapped(`accent${i}`)]).filter((c): c is string => !!c && /^[0-9a-f]{6}$/i.test(c));
  if (accents.length === 6) chart.themePalette = COLOR_TURNS.flatMap(([mod, off]) => accents.map((c) => applyColorMods(c, [...(mod ? [change('lumMod', mod)] : []), ...(off ? [change('lumOff', off)] : [])])));
  // (an automatic series of the first six: the accent Office gives it, saved as that accent; not a pie's, whose slices take them)
  if (chart.themePalette && chart.kind !== 'pie') chart.series.forEach((s, i) => { if (!s.color && !s.scheme && i < 6) s.scheme = `<a:schemeClr val="${mapped(`accent${i + 1}`, own ?? {})}"/>`; });
  shownColors(chart, theme, clrMap, keep);
}

/**
 * A chart kept as saved here, read back into a file whose theme may have changed (or copied into
 * another): its theme colours worked out again from `theme`, if it had any (a chart made here,
 * in its own palette, is left as it is).
 */
export function rethemed(chart: Chart, theme: Record<string, string> | null | undefined, clrMap?: Record<string, string>, keep = false): void {
  // (one in a palette picked here has only its trendlines' colors from the theme: its series stay in that palette)
  const all = !!chart.themePalette || chart.series.some((s) => s.themeColor);
  if (!all && !chart.series.some((s) => s.fit?.themeColor) && !(keep && chart.themeGround)) return;
  delete chart.themePalette;
  for (const s of chart.series) { delete s.themeColor; delete s.fit?.themeColor; }
  if (theme) (all ? themeLook : shownColors)(chart, theme, clrMap, keep);
}

/** A sheet's chart in the workbook's new theme (its colors in a theme's order, "#rrggbb"): the same chart where nothing of it is the theme's. */
export function chartInTheme(chart: Chart, colors: readonly string[]): Chart {
  const theme = Object.fromEntries(SCHEME_ELEMENTS.map((n, i) => [n, (colors[i] ?? '').replace('#', '')]));
  const next: Chart = { ...chart, series: chart.series.map((s) => (s.fit ? { ...s, fit: { ...s.fit } } : { ...s })) };
  rethemed(next, theme, undefined, true);
  return JSON.stringify(next) === JSON.stringify(chart) ? chart : next;
}

/** A chart's theme colors by the names they have in the theme itself, as its own color map (`map`) gives them: it looks so without the map, after a change here, in another theme and when it is saved too. */
export function withMappedColors(chart: Chart, map: Record<string, string> | undefined): void {
  if (!map) return;
  const named = (scheme: string): string => scheme.replace(/^<a:schemeClr val="([^"]+)"/, (all, name: string) => (Object.hasOwn(map, name) && /^\w+$/.test(map[name]) ? `<a:schemeClr val="${map[name]}"` : all));
  for (const s of chart.series) for (const x of [s, s.fit]) if (x?.scheme) x.scheme = named(x.scheme);
  if (chart.backgroundScheme) chart.backgroundScheme = named(chart.backgroundScheme);
}

/** A chart's own color map (c:clrMapOvr > a:overrideClrMapping), when it has one. */
export function chartColorMap(doc: Document): Record<string, string> | undefined {
  const o = kids(kids(doc.documentElement, 'clrMapOvr')[0] ?? null, 'overrideClrMapping')[0];
  if (!o) return undefined;
  const map: Record<string, string> = {};
  for (const a of Array.from(o.attributes)) if (!a.name.includes(':') && a.name !== 'xmlns') map[a.name] = a.value;
  return Object.keys(map).length ? map : undefined;
}
