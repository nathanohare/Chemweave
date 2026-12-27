// Format Favorites as kept in the settings (see ui/format-favorites.ts): a look under a name.

import type { ObjectLook, RunLook } from './format-painter';
import type { Border, CellStyle, Side } from './sheet/workbook';
import { cutAt } from './feedback';
import { FADE, tint } from './colours';

/**
 * A favorite's look. One saved from a spreadsheet's cell with borders also keeps the cell's own
 * borders, all four sides (null: that side has none), so giving it to cells puts back exactly
 * those (an automatic-color border included), which its shape outline alone can't say: a black
 * outline is a shape's default line and gives cells none.
 */
export type FavoriteLook = ObjectLook & { cellBorders?: Partial<Record<Side, Border | null>> };

export interface FormatFavorite { name: string; look: FavoriteLook }

export const FAVORITES_MAX = 60;
/** The longest a favorite's name is kept (in characters, never ending in half of an emoji). */
export const FAVORITE_NAME_MOST = 60;

/** A favorite's name as it is kept: trimmed, and cut to FAVORITE_NAME_MOST characters. */
export const favoriteName = (name: string, most = FAVORITE_NAME_MOST): string => cutAt(name.trim(), most).trimEnd();

/** Favorites read from the settings: only well-formed ones, at most FAVORITES_MAX, names unique. */
export function parseFavorites(raw: unknown): FormatFavorite[] {
  if (!Array.isArray(raw)) return [];
  const out: FormatFavorite[] = [];
  const seen = new Set<string>();
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue;
    const { name, look } = f as { name?: unknown; look?: unknown };
    if (typeof name !== 'string' || !name.trim() || !look || typeof look !== 'object' || Array.isArray(look)) continue;
    // (the same name twice is one favorite; a name that is another's only once cut to 60 characters
    // is kept as "name 2", never dropped)
    if (seen.has(name.trim())) continue;
    seen.add(name.trim());
    let kept = favoriteName(name);
    for (let n = 2; out.some((x) => x.name === kept); n++) kept = `${favoriteName(name, FAVORITE_NAME_MOST - ` ${n}`.length)} ${n}`;
    out.push({ name: kept, look: JSON.parse(JSON.stringify(look)) as FavoriteLook });
    if (out.length >= FAVORITES_MAX) break;
  }
  return out;
}

/** Why a favorite named `name` can't be added: there are as many as are kept, and none of that name to replace. Null when it can. */
export function favoritesFull(list: FormatFavorite[], name: string): string | null {
  if (list.length < FAVORITES_MAX || list.some((x) => x.name === favoriteName(name))) return null;
  return `There are already ${FAVORITES_MAX} favorites, the most that can be kept, so this one was not saved. Delete one you don't need, or give this one the name of the one to replace.`;
}

/** A favorite added (or one of the same name replaced, keeping its place). The list as it was when it is full (`favoritesFull` says so). */
export function withFavorite(list: FormatFavorite[], f0: FormatFavorite): FormatFavorite[] {
  // (named as the settings keep it, so this session's list and the saved one agree)
  const f = { ...f0, name: favoriteName(f0.name) };
  const at = list.findIndex((x) => x.name === f.name);
  if (at >= 0) return list.map((x, i) => (i === at ? f : x));
  return list.length >= FAVORITES_MAX ? list : [...list, f];
}

/**
 * A favorite renamed, keeping its place; a message instead when another favorite already has the
 * new name (never removed in its place: there is no undo for favorites).
 */
export function renamedFavorite(list: FormatFavorite[], from: string, to0: string): FormatFavorite[] | string {
  const to = favoriteName(to0);
  if (to !== from && list.some((x) => x.name === to)) return `There is already a favorite named “${to}”. Choose another name, or delete that one first.`;
  return list.map((x) => (x.name === from ? { ...x, name: to } : x));
}


// ---------------------------------------------------------------- in a spreadsheet's cells

/**
 * The color a favorite's shape looks filled with: its fill's, or its outline's when the fill has no
 * color of its own (as the shape is drawn), paled for the Faded fill. Undefined when it isn't filled.
 */
export function favoriteFill(sh: FavoriteLook['shape']): string | undefined {
  const fill = sh?.filled ? sh.fillColor ?? sh.color : undefined;
  return fill && sh!.fill === 'faded' ? tint(fill, FADE) : fill;
}

/**
 * A favorite's look as cells take it: the fill of its shape, its text's font, size, color,
 * bold, italics and underline, and the alignment. A favorite saved from cells gives back that
 * cell's borders; one saved from a shape gives the cells thin borders of its outline's color, but
 * not of a black outline, which is a shape's default line (so nearly every shape has one). Null
 * when it has nothing cells can show.
 */
export function favoriteCellLook(look: FavoriteLook): { patch: CellStyle; borders?: Partial<Record<Side, Border | undefined>> } | null {
  const patch: CellStyle = {};
  const sh = look.shape, run = look.text?.run;
  if (sh) {
    const fill = favoriteFill(sh);
    if (sh.filled && fill && /^#[0-9a-f]{6}$/i.test(fill)) patch.fill = fill;
    else if (sh.filled === false) patch.fill = undefined;
  }
  if (run) {
    for (const k of ['bold', 'italic', 'underline'] as const) if (run[k] !== undefined) patch[k] = !!run[k];
    if (run.font) patch.font = run.font;
    if (run.size) patch.size = run.size;
  }
  // (a shape's own color, with no text color, is its outline's: not the text's when the fill is that color too, or the text
  // would vanish into it; a text color set by hand is kept)
  const color = run?.color ?? look.colour?.color;
  const hidden = !run?.color && !!patch.fill && color?.toLowerCase() === patch.fill.toLowerCase();
  if (color && /^#[0-9a-f]{6}$/i.test(color) && !hidden) patch.color = color;
  const j = look.text?.justify;
  if (j === 'left' || j === 'center' || j === 'right') patch.align = j;
  let borders = savedCellBorders(look.cellBorders);
  if (!borders && sh && (sh.lineWidth ?? 1) > 0 && sh.color && sh.color !== '#000000' && /^#[0-9a-f]{6}$/i.test(sh.color)) {
    const b: Border = { style: sh.dotted ? 'dotted' : sh.dashed ? 'dashed' : (sh.lineWidth ?? 1) >= 2 ? 'medium' : 'thin', color: sh.color };
    borders = { top: b, right: b, bottom: b, left: b };
  }
  if (!Object.keys(patch).length && !borders) return null;
  return { patch, ...(borders ? { borders } : {}) };
}

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const BORDER_STYLES: readonly string[] = ['thin', 'medium', 'thick', 'double', 'dashed', 'dotted'];

/**
 * The borders a favorite saved from cells kept, every side: a side it had none on is undefined, so
 * the cells given it lose theirs there too. Undefined when it kept no well-formed border at all
 * (settings can be edited by hand).
 */
function savedCellBorders(raw: unknown): Partial<Record<Side, Border | undefined>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Partial<Record<Side, Border | undefined>> = {};
  let any = false;
  for (const side of SIDES) {
    const b = (raw as Record<string, unknown>)[side] as { style?: unknown; color?: unknown } | null | undefined;
    if (!b || typeof b !== 'object' || typeof b.style !== 'string' || !BORDER_STYLES.includes(b.style)) { out[side] = undefined; continue; }
    out[side] = { style: b.style as Border['style'], ...(typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) ? { color: b.color } : {}) };
    any = true;
  }
  return any ? out : undefined;
}

/**
 * A cell's look as a favorite (Save Format as Favorite in a sheet): its fill as a shape's, its font
 * as text's, its first border as the shape's outline, and its borders as they are, for cells.
 */
export function cellFavoriteLook(s: CellStyle): FavoriteLook {
  const run: Record<string, unknown> = {};
  for (const k of ['bold', 'italic', 'underline', 'font', 'size', 'color'] as const) if (s[k] !== undefined) run[k] = s[k];
  const edge = s.borders?.top ?? s.borders?.left ?? s.borders?.bottom ?? s.borders?.right;
  const cellBorders: Partial<Record<Side, Border | null>> = {};
  for (const side of SIDES) { const b = s.borders?.[side]; cellBorders[side] = b ? { style: b.style, ...(b.color ? { color: b.color } : {}) } : null; }
  return {
    // (a cell with no border says so: a shape given this favorite gets no outline, not its default one)
    shape: { filled: !!s.fill, ...(s.fill ? { fillColor: s.fill } : {}), ...(edge?.color ? { color: edge.color } : {}), ...(edge?.style === 'dashed' || edge?.style === 'dotted' ? { dashed: true } : {}), ...(edge?.style === 'dotted' ? { dotted: true } : {}), lineWidth: !edge ? 0 : edge.style === 'medium' || edge.style === 'thick' ? 2 : 1 },
    text: { run: run as RunLook, ...(s.align ? { justify: s.align } : {}) },
    ...(s.color ? { colour: { color: s.color } } : {}),
    // (a cell with no borders keeps none: cells given it keep their own, as from a shape with no outline)
    ...(edge ? { cellBorders } : {}),
  };
}
