// Mouse pointers that say what a click or drag will do. Drawn here as small pictures (no
// picture files), each with a plain system pointer to fall back on.

import type { HandleId } from '../objects';

/** A pointer drawn as a 24 × 24 picture, with its hot spot and a system pointer to fall back on. */
function drawn(svg: string, x: number, y: number, fallback: string): string {
  const body = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${svg}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(body)}") ${x} ${y}, ${fallback}`;
}

/** The selection (marquee) tool over empty space: a small square with a shadow, as ChemDraw shows. */
export const MARQUEE = drawn(
  '<rect x="9" y="9" width="9" height="9" fill="#000" opacity="0.35"/>' +
  '<rect x="7.5" y="7.5" width="9" height="9" fill="#fff" stroke="#000" stroke-width="1"/>',
  12, 12, 'default');

/** Over the handle that turns the selection: a curved arrow. */
export const ROTATE = drawn(
  '<path d="M18.5 12a6.5 6.5 0 1 1-2.2-4.9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' +
  '<path d="M18.5 12a6.5 6.5 0 1 1-2.2-4.9" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"/>' +
  '<path d="M19.6 3.6 L19.4 9.6 L13.6 8.6 Z" fill="#000" stroke="#fff" stroke-width="1" stroke-linejoin="round"/>',
  12, 12, 'grab');

/** Over the handle in the middle of an arrow (or an S-arrow's control point): an arc with arrows to bend it either way. */
export const BEND = drawn(
  '<path d="M4 17 Q12 5 20 17" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' +
  '<path d="M4 17 Q12 5 20 17" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"/>' +
  '<path d="M12 2.5 L12 15.5 M9.5 5 L12 2.5 L14.5 5 M9.5 13 L12 15.5 L14.5 13" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  '<path d="M12 2.5 L12 15.5 M9.5 5 L12 2.5 L14.5 5 M9.5 13 L12 15.5 L14.5 13" fill="none" stroke="#2f6fdf" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  12, 11, 'grab');

/** The eraser: a rubber block, rubbing out at its lower left tip. */
export const ERASER = drawn(
  '<path d="M4 17 L13 6.5 L20 12.5 L12.5 21 L7.5 21 Z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<path d="M4 17 L8.5 11.7 L15.5 17.7 L12.5 21 L7.5 21 Z" fill="#e88a9a" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>',
  5, 19, 'crosshair');

/** Format Painter: a paintbrush, painting at its lower left tip. */
export const BRUSH = drawn(
  '<path d="M3 21 C3 17 5 15.5 7.5 15.5 L9.5 17.5 C9.5 20 7.5 21.5 3 21 Z" fill="#f2c94c" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>' +
  '<path d="M8.5 14.5 L18.5 4.5 A1.6 1.6 0 0 1 20.8 6.8 L10.5 16.5 Z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/>',
  3, 21, 'copy');

/**
 * The I-beam of Document mode and of the text tool in Slides and Design (where it may be over the
 * grey round the slide): black, outlined in white, so it shows on any background. (The system
 * I-beam is drawn by inverting what is under it on Windows, and a mid grey such as Dark Gray's, a
 * page color or shading inverted is the same grey.)
 */
export const IBEAM = drawn(
  '<path d="M8.5 4h7M12 4v16M8.5 20h7" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>' +
  '<path d="M8.5 4h7M12 4v16M8.5 20h7" fill="none" stroke="#000" stroke-width="1.5" stroke-linecap="round"/>',
  12, 12, 'text');

/** What a resize or end handle shows: arrows along the way it drags. */
export function handleCursor(which: HandleId): string {
  switch (which) {
    case 'n': case 's': return 'ns-resize';
    case 'e': case 'w': return 'ew-resize';
    case 'ne': case 'sw': return 'nesw-resize';
    case 'nw': case 'se': return 'nwse-resize';
    case 'mid': return BEND;
    default:
      // a join on a curved arrow moves that point (its handles with it); a control point bends the curve
      if (which[0] === 'b') return (Number(which.slice(1)) + 1) % 3 === 0 ? 'move' : BEND;
      return 'move'; // an arrow's or line's end: it goes wherever it is dragged
  }
}

/** An arc arrow's width or height diamond: the two-way arrow along the way it drags, for an arrow whose line from tail to head is at `deg` degrees. */
export const arcHandleCursor = (which: 'ea' | 'eb', deg: number): string => turnedHandleCursor(which === 'ea' ? 'e' : 's', deg);

/** A resize handle's pointer on a box turned `deg` degrees clockwise: the two-way arrow nearest its turned direction. */
export function turnedHandleCursor(which: HandleId, deg: number): string {
  const ways: Partial<Record<HandleId, number>> = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };
  const a = ways[which];
  if (a === undefined || !deg) return handleCursor(which);
  const k = ((Math.round((a + deg) / 45) % 4) + 4) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}

let lastInk = { key: '', css: '' };
/** The ink tools' pointer: a dot in the pen's color and size on screen (kept big enough to see), or the ink eraser's ring. */
export function inkCursor(pen: { color: string; size: number } | null): string {
  const d = pen ? Math.max(4, Math.min(48, Math.round(pen.size))) : 12;
  const key = `${pen?.color ?? 'eraser'} ${d}`;
  if (lastInk.key === key) return lastInk.css;
  const n = d + 4, c = n / 2;
  // (a white and a dark ring, so it shows on any color)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><circle cx="${c}" cy="${c}" r="${d / 2 + 1}" fill="none" stroke="#fff" stroke-width="1.5"/><circle cx="${c}" cy="${c}" r="${d / 2}" fill="${pen ? pen.color : '#fff'}" stroke="#444" stroke-width=".75"/></svg>`;
  lastInk = { key, css: `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${Math.round(c)} ${Math.round(c)}, crosshair` };
  return lastInk.css;
}

/** What the drawing area shows when the pointer is still, by what is under it and the tool. */
export interface PointerState {
  tool: string;
  /** What the pointer is over: an atom or bond, another object, or nothing. */
  over: 'chem' | 'object' | null;
  /** The pointer is over something selected (a drag there moves it). */
  overSelection: boolean;
  /** Ctrl (Cmd on a Mac) is held: a drag copies. */
  ctrl: boolean;
  /** Slides and Design: the select tool keeps the usual arrow, as in PowerPoint. */
  slides: boolean;
  /** Over a text box that takes typing at a click. */
  typing: boolean;
  /** Over an arrow's line (not one of its handles): with the select tool, a drag moves the whole arrow. */
  arrow?: boolean;
}

export function pointerFor(s: PointerState): string {
  if (s.typing) return s.slides ? IBEAM : 'text';
  if (s.overSelection && s.tool !== 'eraser') return s.ctrl ? 'copy' : 'grab';
  switch (s.tool) {
    case 'select':
      // a drag on an arrow takes the whole arrow with it: the grab hand says so
      if (s.arrow) return s.ctrl ? 'copy' : 'grab';
      if (s.over) return s.slides ? 'move' : 'crosshair';
      return s.slides ? '' : MARQUEE;
    case 'eraser': return ERASER;
    // (Slides and Design: the I-beam may be over the grey round the slide, so it is outlined)
    case 'text': return s.slides ? IBEAM : 'text';
    // the Perspective tools: a structure takes a drag (to turn it); empty space a selection box
    case 'perspective': return s.over === 'chem' ? 'grab' : s.over ? 'default' : MARQUEE;
    default: return 'crosshair';
  }
}
