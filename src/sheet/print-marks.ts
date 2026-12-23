// What a cell draws besides its text, as a picture for a printed page (the grid draws these on its
// canvas): a data bar, an icon of an icon set and a sparkline. The picture is one SVG the size of
// the cell, which the page puts behind the cell's text.

import type { Sheet } from './workbook';
import { safeColor } from '../render/css-string';
import { sparklineAt, sparkSource, sparkShape, sparkValues, groupLimits, sparkLimits, type SparklineGroup, type Sparkline } from './sparklines';

const ICON_COLOURS = ['#e0453a', '#f2b81b', '#3a9b4a'];
const n = (x: number) => Math.round(x * 100) / 100;
/** A colour from a file, as one a picture can hold (anything else is black). */
const col = (v: string | undefined): string => safeColor(v) ?? '#000000';

/** An icon of an icon set (level 0 the lowest, 2 the highest) with its left edge at x and its middle at cy. */
function iconSvg(set: string, level: number, x: number, cy: number, size: number): string {
  if (size <= 0) return '';
  const fill = ICON_COLOURS[level] ?? ICON_COLOURS[1];
  const r = size / 2, cx = x + r;
  const pts = (list: [number, number][]) => list.map(([a, b]) => `${n(cx + a)},${n(cy + b)}`).join(' ');
  if (set === 'arrows') {
    const a = level === 2 ? -Math.PI / 2 : level === 1 ? 0 : Math.PI / 2;
    const turned = ([px, py]: [number, number]): [number, number] => [(px * Math.cos(a) - py * Math.sin(a)) * r, (px * Math.sin(a) + py * Math.cos(a)) * r];
    return `<polygon fill="${fill}" points="${pts(([[0.9, 0], [0, -0.8], [0, -0.3], [-0.9, -0.3], [-0.9, 0.3], [0, 0.3], [0, 0.8]] as [number, number][]).map(turned))}"/>`;
  }
  if (set === 'lights') return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.85)}" fill="${fill}" stroke="rgba(0,0,0,0.35)" stroke-width="1"/>`;
  if (set === 'marks') {
    const mark = level === 2 ? `M${n(cx - r * 0.45)} ${n(cy)}L${n(cx - r * 0.1)} ${n(cy + r * 0.35)}L${n(cx + r * 0.45)} ${n(cy - r * 0.35)}`
      : level === 1 ? `M${n(cx)} ${n(cy - r * 0.45)}L${n(cx)} ${n(cy + r * 0.1)}M${n(cx)} ${n(cy + r * 0.42)}L${n(cx)} ${n(cy + r * 0.44)}`
        : `M${n(cx - r * 0.35)} ${n(cy - r * 0.35)}L${n(cx + r * 0.35)} ${n(cy + r * 0.35)}M${n(cx + r * 0.35)} ${n(cy - r * 0.35)}L${n(cx - r * 0.35)} ${n(cy + r * 0.35)}`;
    return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r * 0.9)}" fill="${fill}"/><path d="${mark}" fill="none" stroke="#fff" stroke-width="${n(Math.max(1, size / 7))}" stroke-linecap="round"/>`;
  }
  if (set === 'flags') {
    return `<line x1="${n(x + size * 0.2)}" y1="${n(cy + r * 0.9)}" x2="${n(x + size * 0.2)}" y2="${n(cy - r * 0.9)}" stroke="#555" stroke-width="${n(Math.max(1, size / 10))}"/>`
      + `<polygon fill="${fill}" points="${n(x + size * 0.22)},${n(cy - r * 0.9)} ${n(x + size * 0.95)},${n(cy - r * 0.5)} ${n(x + size * 0.22)},${n(cy - r * 0.05)}"/>`;
  }
  // stars: empty, half and full
  const star = Array.from({ length: 10 }, (_, i) => { const rr = i % 2 ? r * 0.42 : r * 0.95, a = -Math.PI / 2 + (i * Math.PI) / 5; return `${n(cx + rr * Math.cos(a))},${n(cy + rr * Math.sin(a))}`; }).join(' ');
  const outline = `<polygon points="${star}" fill="${level === 2 ? '#f2b81b' : 'none'}" stroke="#c99200" stroke-width="1"/>`;
  return level === 1 ? `<clipPath id="h"><rect x="${n(cx - r)}" y="${n(cy - r)}" width="${n(r)}" height="${n(size)}"/></clipPath><polygon points="${star}" fill="#f2b81b" clip-path="url(#h)"/>${outline}` : outline;
}

/** The axis limits of sparkline groups already worked out for one print or picture of a sheet. */
export type SparkLimitsKept = Map<SparklineGroup, { min?: number; max?: number }>;

/** A sparkline's picture in a w × h cell. */
function sparklineSvg(s: Sheet, g: SparklineGroup, it: Sparkline, w: number, h: number, limits?: SparkLimitsKept): string {
  const wb = s.wb;
  const valuesOf = (item: Sparkline): (number | null)[] => {
    const src = sparkSource(item.data);
    const sh = src?.sheet ? wb.sheetNamed(src.sheet) : s;
    if (!src || !sh) return [];
    return sparkValues(sh, src.range, !!g.hidden);
  };
  const vals = valuesOf(it);
  const nums = vals.filter((v): v is number => v !== null);
  let set = limits?.get(g);
  if (!set) {
    const all = g.minAxis === 'group' || g.maxAxis === 'group' ? g.items.flatMap(valuesOf).filter((v): v is number => v !== null) : [];
    set = groupLimits(g, all);
    limits?.set(g, set);
  }
  const lim = sparkLimits(g, nums, set);
  const shape = sparkShape(g, vals, w - 2, h - 2, lim);
  const parts: string[] = [];
  if (shape.axis !== undefined) parts.push(`<line x1="0" y1="${Math.round(shape.axis) + 0.5}" x2="${w - 2}" y2="${Math.round(shape.axis) + 0.5}" stroke="${col(g.axisColor ?? '#000000')}" stroke-width="1"/>`);
  for (const b of shape.bars ?? []) parts.push(`<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${col(b.color)}"/>`);
  if (shape.line) {
    // (a gap in the data breaks the line)
    let run: string[] = [];
    const runs: string[][] = [];
    for (const p of shape.line) { if (!p) { if (run.length) runs.push(run); run = []; } else run.push(`${n(p.x)},${n(p.y)}`); }
    if (run.length) runs.push(run);
    for (const pts of runs) parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${col(g.color)}" stroke-width="${n(Math.max(0.75, ((g.weight ?? 0.75) * 96) / 72))}" stroke-linejoin="round"/>`);
    for (const d of shape.dots ?? []) parts.push(`<circle cx="${n(d.x)}" cy="${n(d.y)}" r="2" fill="${col(d.color)}"/>`);
  }
  return `<g transform="translate(1,1)">${parts.join('')}</g>`;
}

/**
 * The SVG (without its tag) of what the cell at (r, c), `w` × `h` pixels, draws beside its text:
 * its conditional format's data bar and icon, and its sparkline. '' when it has none.
 */
export function cellMarks(s: Sheet, r: number, c: number, w: number, h: number, limits?: SparkLimitsKept): string {
  const look = s.condLook(r, c);
  const out: string[] = [];
  // (a row too short to hold one, under 4 px, shows none)
  if (look?.bar && h >= 4) {
    const bar = look.bar, barCol = bar.negative ? '#ff0000' : col(bar.color), inner = w - 4;
    const bx = 2 + bar.from * inner, bw = Math.max(1, (bar.to - bar.from) * inner), by = 2, bh = Math.max(2, h - 5);
    const id = 'g';
    if (bar.gradient) out.push(`<linearGradient id="${id}" x1="${bar.negative ? 1 : 0}" x2="${bar.negative ? 0 : 1}"><stop offset="0" stop-color="${barCol}"/><stop offset="1" stop-color="#fff"/></linearGradient>`);
    out.push(`<rect x="${n(bx)}" y="${by}" width="${n(bw)}" height="${bh}" fill="${bar.gradient ? `url(#${id})` : barCol}" stroke="${barCol}" stroke-width="1"/>`);
  }
  if (look?.icon) { const svg = iconSvg(look.icon.set, look.icon.level, 3, h / 2, Math.min(14, h - 4)); if (svg) out.push(svg); }
  const sp = s.sparklines.length ? sparklineAt(s.sparklines, r, c) : null;
  if (sp && h >= 4) out.push(sparklineSvg(s, sp.group, sp.item, w, h, limits));
  return out.join('');
}
