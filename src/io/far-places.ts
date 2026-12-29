// The farthest from the page that an opened file's drawing may be. A damaged or made-up file can put an
// atom, a text or a shape any distance away. Past about 10^15 points a place plus one square of the
// canvas is the same number, so painting the page there would never end, and long before that what is far
// off can't be drawn or found. The readers of chemistry files bring such places in to this limit.

/** The farthest from the origin, in points, that a place is read (some 350 meters; ChemDraw's own files hold 32,768 points): far beyond any page. */
export const MAX_PLACE = 1e6;

/** What opening a file with such places says. */
export const FAR_NOTE = 'extremely far from the page: moved closer, to where it can be drawn';

/** A place no farther than `most` from the origin; one that isn't a number is left as it is. */
export const nearPlace = (v: number, most = MAX_PLACE): number => (v > most ? most : v < -most ? -most : v);

let brought = 0;
/** How many places of ChemDraw files placesOf has brought closer so far: a reader compares it before and after. */
export const farPlacesRead = (): number => brought;

/**
 * The numbers of a ChemDraw file's place, box or list of points, none farther from the page than MAX_PLACE.
 * One with something in it that isn't a number (a damaged file) is no place: none.
 */
export function placesOf(v: string | null): number[] {
  if (!v || !v.trim()) return [];
  const out = v.trim().split(/[\s,]+/).map(Number);
  let far = 0;
  for (let i = 0; i < out.length; i++) {
    if (Number.isNaN(out[i])) return [];
    const near = nearPlace(out[i]);
    if (near !== out[i]) { out[i] = near; far++; }
  }
  brought += far;
  return out;
}

/** A number of a ChemDraw object that sets how far it reaches (a TLC spot's Rf or width), no less than `least` and no more than `most`; one past them is counted as a place brought closer. */
export function within(v: number, least: number, most: number): number {
  const near = Math.max(least, Math.min(most, v));
  if (near !== v) brought++;
  return near;
}

/**
 * A file's bond lengths, shortest first, less those to atoms put extremely far off: from the first one more than a
 * thousand times the one before it, where it is longer than any program draws a bond (1,000 ångströms, points or pixels,
 * or a million after two atoms all but on one spot). However many go to such an atom, they say nothing of the drawing's scale.
 */
export function soundLengths(lengths: readonly number[]): number[] {
  const all = [...lengths].sort((a, b) => a - b), gap = all.findIndex((l, i) => i > 0 && l > (all[i - 1] < 0.1 ? 1e6 : 1000) && l > 1000 * all[i - 1]);
  return gap < 0 ? all : all.slice(0, gap);
}

/** The middle one of the most of `vs` that lie within `most` of one another (all of them, but in a damaged file); of two such lots, those nearer the origin. */
export function middle(vs: number[], most: number): number {
  const s = vs.sort((a, b) => a - b), near = (i: number) => Math.min(Math.abs(s[i]), Math.abs(s[i + n - 1]));
  let at = 0, n = 0;
  for (let i = 0, j = 0; i < s.length; i++) {
    while (j < s.length && s[j] - s[i] <= most) j++;
    if (j - i > n) { at = i; n = j - i; } else if (j - i === n && near(i) < near(at)) at = i;
  }
  return n ? s[at + (n >> 1)] : 0;
}

/** The widest gap between two places of one far-off group, as a share of how far a place may be. */
const GROUP_GAP = 1 / 200;

/**
 * Where each of `offs` (distances from the middle along x or y) farther than `most` is brought: just inside that limit, and a
 * group of them close to one another moved as one, so two atoms far off together don't end on one spot. A group that reaches
 * back to the middle is no far-off one: its places past the limit are cut to it.
 */
function broughtIn(offs: readonly number[], most: number): Map<number, number> {
  const to = new Map<number, number>();
  for (const way of [1, -1]) {
    const s = offs.flatMap((v) => (v * way > 0 ? [v * way] : [])).sort((a, b) => b - a);
    for (let i = 0; i < s.length && s[i] > most;) {
      let j = i;
      while (j + 1 < s.length && s[j] - s[j + 1] <= most * GROUP_GAP) j++;
      const top = s[i], whole = s[i] - s[j] <= most / 2 && s[j] > most / 2;
      for (; i <= j; i++) if (whole) to.set(s[i] * way, (most - (top - s[i])) * way); else if (s[i] > most) to.set(s[i] * way, most * way);
    }
  }
  return to;
}

/** An object's place: its fields for x and y. */
export type PlaceIn = [o: object, x: string | number, y: string | number];

/**
 * Bring places in a file's own units no farther than `most` from the middle of what is there (`middle`, so
 * stray ones don't move it; those close together stay as far apart as they were), and that middle to the origin where it
 * is itself farther than that. Returns the middle and how many places were brought closer. Call `soundNumbers` first.
 */
export function bringNear(places: readonly PlaceIn[], most: number): { x: number; y: number; far: number } {
  const c = [1, 2].map((k) => middle(places.map((p) => (p[0] as Record<string, number>)[p[k] as string]), most)), to = c.map((v) => (Math.abs(v) > most ? 0 : v));
  const brings = c.map((m, k) => broughtIn(places.map((p) => (p[0] as Record<string, number>)[p[k + 1] as string] - m), most));
  let far = 0;
  for (const p of places) for (const k of [0, 1]) {
    const o = p[0] as Record<string, number>, key = p[k + 1] as string, off = o[key] - c[k], near = brings[k].get(off) ?? off;
    if (near !== off) far++;
    // (one that stays is left exactly as it was)
    if (near !== off || to[k] !== c[k]) o[key] = to[k] + near;
  }
  return { x: to[0], y: to[1], far };
}

/** Past this a file's number can't be reckoned with: the lengths of its bonds would come out endless. */
const HUGE = 1e100;

/** Endless numbers among places made ones that can be reckoned with, and what isn't a number 0. */
export function soundNumbers(places: readonly PlaceIn[]): void {
  for (const p of places) for (const key of [p[1], p[2]] as string[]) {
    const o = p[0] as Record<string, number>;
    if (!(Math.abs(o[key]) <= HUGE)) o[key] = Number.isNaN(o[key]) ? 0 : nearPlace(o[key], HUGE);
  }
}
