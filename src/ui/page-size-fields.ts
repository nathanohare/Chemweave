import { MAX_SIDE_PT } from './size-units';
import { PAPER, type PageSetup } from '../model';
import type { Field } from './ask';
import { inchesRead, inchesShown, lengthUnit } from './length-unit';

/**
 * Page Setup displays paper dimensions in inches or centimeters (Settings ▸ Units), including its half-inch margins. `paper` is the
 * Paper choice the window opens with. Choosing Custom Size puts back the size last typed for it, or
 * else the last real size (so the boxes are never left blank after No page). Picking the other
 * Orientation swaps a custom width and height; a size typed by hand is otherwise kept as typed.
 */
export function pageSizeFields(width: number, height: number, paper?: string): Field[] & { way: NonNullable<Field['follow']> } {
  const inches = (points: number) => inchesShown((points + 72) / 72);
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
      name, label, value: inches(value), type: 'number', unit: lengthUnit(),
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

/**
 * The page Page Setup's answers give, still ChemDraw's poster when it was one: one sheet of its own
 * size. A poster of about a paper's size shows that paper in the window, so with it left as it is (or
 * turned) the poster keeps its own size; another paper, or more pages, makes it an ordinary page.
 */
export function posterStill(was: PageSetup | null, next: PageSetup): PageSetup {
  if (!was?.poster || next.grow || (next.across ?? 1) > 1 || (next.down ?? 1) > 1) return next;
  if (!next.name) return { ...next, poster: true };
  const near = (w: number, h: number) => Math.abs(next.w - w) < 1 && Math.abs(next.h - h) < 1;
  if (near(was.w, was.h)) return { ...next, w: was.w, h: was.h, poster: true };
  return near(was.h, was.w) ? { ...next, w: was.h, h: was.w, poster: true } : next;
}

/** The page's width and height in points (inside the half-inch margins) that Page Setup's answers give: a paper size turned to the Orientation picked, a custom size as typed. `was`: the page's size before; a side left as it was shown (or swapped with the other) stays exactly that, not the rounded number in its box. */
export function pageSizeOf(got: Record<string, string>, was?: { w: number; h: number } | null): { w: number; h: number; name?: string } {
  const p = PAPER.find((x) => x.name === got.paper);
  if (!p) {
    const side = (typed: string, usual: number, olds: number[]) => {
      for (const s of olds) if (typed.trim() === inchesShown((s + 72) / 72)) return s;
      return Math.min(MAX_SIDE_PT - 72, Math.max(72, ((inchesRead(typed, NaN) || usual) - 1) * 72));
    };
    return { w: side(got.w ?? '', 8.5, was ? [was.w, was.h] : []), h: side(got.h ?? '', 11, was ? [was.h, was.w] : []) };
  }
  return (got.way === 'landscape') === p.w > p.h ? { w: p.w, h: p.h, name: p.name } : { w: p.h, h: p.w, name: p.name };
}
