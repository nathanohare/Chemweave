// Waiting for a drawing's pictures with effects before a picture of it is recorded (picture-fx.ts).

import type { PictureFx } from '../model';
import { fxPicturesReady, hasFx, type FxPicture } from './picture-fx';

/** The pictures among these shapes that are drawn from a decoded copy: those with effects, and the picture filling a design shape, cut to its outline. */
export const needDecoding = (shapes: Iterable<{ kind: string; src?: string; fx?: PictureFx; picFill?: { src: string } }>): FxPicture[] =>
  [...shapes].flatMap((s): FxPicture[] => (s.kind === 'picture' ? (hasFx(s.fx) ? [s] : []) : s.picFill?.src ? [{ src: s.picFill.src }] : []));

/**
 * Wait for a drawing's pictures with effects to decode (fxPicturesReady), so a picture of it recorded
 * next (a copy, a Word or PowerPoint picture) shows their effects rather than the whole original.
 */
export async function fxDrawingReady(d: { shapes: Map<number, { kind: string; src?: string; fx?: PictureFx; picFill?: { src: string } }> }): Promise<void> {
  const withFx = needDecoding(d.shapes.values());
  if (withFx.length) await fxPicturesReady(withFx);
}
