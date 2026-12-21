// Waiting for a drawing's pictures with effects before a picture of it is recorded (picture-fx.ts).

import type { PictureFx } from '../model';
import { fxPicturesReady, hasFx, type FxPicture } from './picture-fx';

/**
 * Wait for a drawing's pictures with effects to decode (fxPicturesReady), so a picture of it recorded
 * next (a copy, a Word or PowerPoint picture) shows their effects rather than the whole original.
 */
export async function fxDrawingReady(d: { shapes: Map<number, { kind: string; src?: string; fx?: PictureFx }> }): Promise<void> {
  const withFx = [...d.shapes.values()].filter((s) => s.kind === 'picture' && hasFx(s.fx)) as FxPicture[];
  if (withFx.length) await fxPicturesReady(withFx);
}
