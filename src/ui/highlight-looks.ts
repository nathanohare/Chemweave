// Saved highlight looks: ready-made ones, and your own (kept in the settings file). A look is a
// highlight's style (shape, soft edges, outline, texture…) and, for your own, its colour.

import type { HighlightStyle } from '../model';
import { highlightStyleFromTag } from '../render/highlight';

export interface HighlightLookPreset {
  name: string;
  /** Your own looks keep their colour; the ready-made ones keep the highlight's colour. */
  colour?: string;
  style: HighlightStyle;
}

export const BUILT_IN_LOOKS: HighlightLookPreset[] = [
  { name: 'Classic', style: {} },
  { name: 'Smooth band', style: { smooth: true } },
  { name: 'Straight, centered on double bonds', style: { shape: 'straight', centre: true } },
  { name: 'Soft marker', style: { smooth: true, soft: true, softAmount: 0.5 } },
  { name: 'Hollow (soft middle)', style: { smooth: true, soft: true, softSide: 'inner', softAmount: 0.7 } },
  { name: 'Outline only', style: { smooth: true, fill: 'none', line: 'solid' } },
  { name: 'Dashed outline', style: { shape: 'straight', fill: 'none', line: 'dashed' } },
  { name: 'Hatched', style: { smooth: true, transparency: 0.6, pattern: 'hatch', line: 'solid', lineWidth: 0.5 } },
  { name: 'Stippled', style: { smooth: true, fill: 'none', pattern: 'dots' } },
  { name: 'Glow', style: { smooth: true, glow: true } },
  { name: 'Neon (outline and glow)', style: { smooth: true, fill: 'none', line: 'solid', lineWidth: 1, glow: true, glowSize: 0.2, glowTransparency: 0.3 } },
  { name: 'Lifted (soft shadow)', style: { smooth: true, shadow: true, shadowBlur: 0.15, shadowDistance: 0.08 } },
  { name: 'Gradient across', style: { smooth: true, fill: 'linear' } },
  { name: 'Bright middle (gradient to the edge)', style: { smooth: true, fill: 'edge' } },
  { name: 'Transparent', style: { smooth: true, transparency: 0.5 } },
];

/** How many looks of your own are kept, and how long a name is. */
export const MAX_LOOKS = 100, MAX_LOOK_NAME = 80;

/** A look's name as it is kept: no longer than MAX_LOOK_NAME. */
export const lookName = (name: string): string => [...name.trim().slice(0, 2 * MAX_LOOK_NAME)].slice(0, MAX_LOOK_NAME).join('').trim();

/** A name as it is kept that none of `looks` has: numbered, (2), when it was cut short to one of theirs. */
function freeName(name: string, looks: readonly HighlightLookPreset[]): string {
  const kept = lookName(name), short = [...kept].slice(0, MAX_LOOK_NAME - 6).join('').trimEnd(), taken = new Set(looks.map((l) => l.name));
  let out = kept;
  for (let n = 2; n <= MAX_LOOKS + 1 && taken.has(out); n++) out = `${short} (${n})`;
  return out;
}

/**
 * Your own looks with one more, saved last: in place of one of the same name (one too long to be kept whole takes no other's place), or null when
 * there are as many as are kept, so none is saved that the next start would leave out.
 */
export function withLook(own: readonly HighlightLookPreset[], look: HighlightLookPreset): HighlightLookPreset[] | null {
  const name = [...look.name.trim()].length > MAX_LOOK_NAME ? freeName(look.name, own) : lookName(look.name), rest = own.filter((l) => l.name !== name);
  return rest.length >= MAX_LOOKS ? null : [...rest, { ...look, name }];
}

/** Your own looks as read from the settings file, keeping only what makes sense. */
export function parseLooks(raw: unknown): HighlightLookPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: HighlightLookPreset[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const v = r as Record<string, unknown>;
    if (typeof v.name !== 'string' || !v.name.trim() || seen.has(v.name.trim())) continue;
    seen.add(v.name.trim());
    const style = highlightStyleFromTag(JSON.stringify(v.style ?? {})) ?? {};
    const colour = typeof v.colour === 'string' && /^#[0-9a-f]{6}$/i.test(v.colour) ? v.colour.toLowerCase() : undefined;
    // (two long names alike as far as they are kept are two looks still: the second is numbered)
    out.push({ name: freeName(v.name, out), ...(colour ? { colour } : {}), style });
    if (out.length >= MAX_LOOKS) break;
  }
  return out;
}
