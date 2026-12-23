import { PAPER } from '../model';
import type { Field } from './ask';

/**
 * Page Setup displays paper dimensions in inches, including its half-inch margins. `paper` is the
 * Paper choice the window opens with. Choosing Custom Size puts back the size last typed for it, or
 * else the last real size (so the boxes are never left blank after No page). Picking the other
 * Orientation swaps a custom width and height; a size typed by hand is otherwise kept as typed.
 */
export function pageSizeFields(width: number, height: number, paper?: string): Field[] & { way: NonNullable<Field['follow']> } {
  const inches = (points: number) => String(Math.round((points + 72) / 72 * 100) / 100);
  // (the height a swap gives, worked out as the width changes: by then the width's box holds the height)
  let swappedHeight: string | undefined;
  // the custom size last typed
  const typed: Record<string, string> = {};
  // the last size in the boxes, neither of them blank
  const last: Record<string, string> = { w: inches(width), h: inches(height) };
  const dimension = (name: 'w' | 'h', label: string, value: number): Field => {
    let custom: string | undefined;
    let prev = paper;
    return {
      name, label, value: inches(value), type: 'number', unit: 'in',
      disabledWhen: (v) => v.paper !== 'custom',
      follow: (v, changed) => {
        if (changed !== 'paper' && changed !== 'way') return undefined;
        if (changed === 'paper') {
          if (prev === 'custom' && v[name] !== '') custom = typed[name] = v[name];
          prev = v.paper;
        }
        if (v[name] !== '') last[name] = v[name];
        if (v.paper === 'none') return '';
        if (v.paper === 'custom' && changed === 'way') {
          if (name === 'h') { const h = swappedHeight; swappedHeight = undefined; return h; }
          const now = wayOf(v);
          if (!now || now === v.way) return undefined;
          swappedHeight = v.w;
          return v.h;
        }
        if (v.paper === 'custom') return custom ?? (v[name] === '' ? last[name] : undefined);
        const size = PAPER.find((p) => p.name === v.paper);
        if (!size) return undefined;
        const landscape = v.way === 'landscape';
        const w = landscape ? Math.max(size.w, size.h) : Math.min(size.w, size.h);
        const h = landscape ? Math.min(size.w, size.h) : Math.max(size.w, size.h);
        return inches(name === 'w' ? w : h);
      },
    };
  };
  // Orientation, for its own field: the custom size's way up when it is typed or comes back (each side as its own box puts it back)
  const back = (v: Record<string, string>, name: 'w' | 'h') => typed[name] ?? (v[name] || last[name]);
  const way: NonNullable<Field['follow']> = (v, changed) => (changed === 'paper' && v.paper === 'custom' ? wayOf({ w: back(v, 'w'), h: back(v, 'h') }) : followTypedSize(v, changed));
  return Object.assign([dimension('w', 'Width', width), dimension('h', 'Height', height)], { way });
}

/** Which way up the width and height typed are: undefined for a square, or with a box left blank. */
function wayOf(v: Record<string, string>): 'portrait' | 'landscape' | undefined {
  const w = Number(v.w), h = Number(v.h);
  return w > 0 && h > 0 && w !== h ? (w > h ? 'landscape' : 'portrait') : undefined;
}

/** Orientation shows which way up a custom size typed by hand is. */
export const followTypedSize: NonNullable<Field['follow']> = (v, changed) => (v.paper === 'custom' && (changed === 'w' || changed === 'h') ? wayOf(v) : undefined);

/** The page's width and height in points (inside the half-inch margins) that Page Setup's answers give: a paper size turned to the Orientation picked, a custom size as typed. */
export function pageSizeOf(got: Record<string, string>): { w: number; h: number; name?: string } {
  const p = PAPER.find((x) => x.name === got.paper);
  if (!p) return { w: Math.max(72, (Number(got.w) || 8.5) * 72 - 72), h: Math.max(72, (Number(got.h) || 11) * 72 - 72) };
  return (got.way === 'landscape') === p.w > p.h ? { w: p.w, h: p.h, name: p.name } : { w: p.h, h: p.w, name: p.name };
}
