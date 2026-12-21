// Waiting for a drawing's pictures with effects before a picture of it is recorded (picture-fx.ts).

import type { PictureFx } from '../model';
import { fxPicturesReady, hasFx, type FxPicture } from './picture-fx';
import { imageFor, imageLoading } from './images';

type Drawn = { shapes: Map<number, { kind: string; hidden?: boolean; src?: string; fx?: PictureFx; picFill?: { src?: string } }> };

/**
 * A drawing's pictures drawn from a decoded copy: those with effects, and the pictures shapes are
 * filled with (Shape Fill ▸ Picture), which a recorded picture cuts to the shape. `all`: plain
 * pictures too, for a bitmap, which draws every one from its decoded image.
 */
export function decodedPictures(d: Drawn, all = false): FxPicture[] {
  const out: FxPicture[] = [];
  for (const s of d.shapes.values()) {
    if (s.kind === 'picture') { if (all || hasFx(s.fx)) out.push(s as FxPicture); }
    else if (s.picFill?.src) out.push({ src: s.picFill.src });
  }
  return out;
}

/**
 * Wait for a drawing's pictures with effects to decode (fxPicturesReady), so a picture of it recorded
 * next (a copy, a Word or PowerPoint picture) shows their effects rather than the whole original.
 */
export async function fxDrawingReady(d: Drawn): Promise<void> {
  const pics = decodedPictures(d);
  if (pics.length) await fxPicturesReady(pics);
}

/** Whether any of those pictures is still loading (each starts to, if it hasn't been asked for yet). */
export function fxDrawingLoading(d: Drawn): boolean {
  return decodedPictures(d).map((p) => imageLoading(p.src!)).some(Boolean);
}

/** How many shapes shown are filled with a picture that isn't there (not decoded in time, or not decodable): a recorded picture leaves the fill out. */
export function unreadFills(d: Drawn): number {
  return [...d.shapes.values()].filter((s) => s.kind !== 'picture' && !s.hidden && !!s.picFill?.src && !imageFor(s.picFill.src)).length;
}
