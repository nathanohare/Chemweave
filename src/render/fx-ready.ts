// Waiting for a drawing's pictures with effects before a picture of it is recorded (picture-fx.ts).

import type { PictureFx } from '../model';
import { fxPicturesReady, fxSrcToShare, hasFx, picFillFx, type FxPicture } from './picture-fx';
import { imageLoading } from './images';

type DrawnShape = { kind: string; hidden?: boolean; src?: string; fx?: PictureFx; geo?: string; flipH?: boolean; flipV?: boolean; picFill?: { src?: string; transparency?: number; px?: { w: number; h: number } }; x1: number; y1: number; x2: number; y2: number };
type Drawn = { shapes: Map<number, DrawnShape> };

/**
 * A drawing's pictures drawn from a decoded copy: those with effects, and the pictures shapes are
 * filled with (Shape Fill ▸ Picture), which a recorded picture cuts to the shape. `all`: plain
 * pictures too, for a bitmap, which draws every one from its decoded image. (A picture shape with no
 * picture of its own, as a damaged file can hold, has nothing to load.)
 */
export function decodedPictures(d: Drawn, all = false): FxPicture[] {
  const out: FxPicture[] = [];
  for (const s of d.shapes.values()) {
    if (s.kind === 'picture') { if (s.src && (all || hasFx(s.fx))) out.push(s as FxPicture); }
    else if (s.picFill?.src) out.push({ src: s.picFill.src });
  }
  return out;
}

/**
 * Wait for a drawing's pictures with effects to decode (fxPicturesReady), so a picture of it recorded
 * next (a copy, a Word or PowerPoint picture) shows their effects rather than the whole original.
 * `all`: for its plain pictures too (decodedPictures).
 */
export async function fxDrawingReady(d: Drawn, all = false): Promise<void> {
  const pics = decodedPictures(d, all);
  if (pics.length) await fxPicturesReady(pics);
}

/** Whether any of those pictures is still loading (each starts to, if it hasn't been asked for yet). */
export function fxDrawingLoading(d: Drawn, all = false): boolean {
  return decodedPictures(d, all).map((p) => imageLoading(p.src!)).some(Boolean);
}

/**
 * Whether a recorded picture leaves out the picture this shape is filled with: one cut to the shape whose
 * cut copy can't be made. A rectangle's is not cut, so it is drawn from its own data, decoded or not.
 */
export function fillLeftOut(s: DrawnShape): boolean {
  if (s.kind !== 'geo' || s.hidden || !s.picFill?.src) return false;
  const fx = picFillFx(s.geo, s.picFill.transparency);
  // (the same settings as the renderer draws it with, so the copy made to try it is the one drawn)
  return fxSrcToShare({ src: s.picFill.src, px: s.picFill.px, fx, x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, ...(fx?.shape && (s.flipH || s.flipV) ? { cutFlip: { h: s.flipH, v: s.flipV } } : {}) }) === undefined;
}

/** How many shapes shown are filled with a picture that a recorded picture leaves out (fillLeftOut). */
export function unreadFills(d: Drawn): number {
  return [...d.shapes.values()].filter(fillLeftOut).length;
}
