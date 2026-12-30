// The pictures of an import waiting for the review window. A few are kept as they are; past a limit
// each is packed as a PNG until it is read: a hundred photos, or a long PDF's drawings, are gigabytes
// of pixels otherwise.

import type { Pixels } from '../recognise/picture';

/** The pixels of the pictures of one import kept unpacked, in bytes: four of 2,000 × 2,000. */
const MOST_UNPACKED = 64 * 1024 * 1024;

/** A picture's pixels, or the PNG they are packed in. */
export type KeptPicture = Pixels | Blob;

function pixelsPngBlob(p: Pixels): Promise<Blob | null> {
  // (a see-through pixel's color is not kept exactly: such a picture stays as it is)
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] !== 255) return Promise.resolve(null);
  const c = document.createElement('canvas');
  c.width = p.width;
  c.height = p.height;
  const ctx = c.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  return new Promise((done) => { c.toBlob((b) => { c.width = c.height = 0; done(b); }, 'image/png'); });
}

/** Keeps the pictures of one import: the first as they are, the others packed (or as they are where that can't be done). */
export function pictureKeeper(most = MOST_UNPACKED, pack: (p: Pixels) => Promise<Blob | null> = pixelsPngBlob): (p: Pixels) => Promise<KeptPicture> {
  let held = 0;
  return async (p) => {
    if (held + p.data.length > most) {
      const b = await pack(p).catch(() => null);
      if (b) return b;
    }
    held += p.data.length;
    return p;
  };
}

/** The pixels of a picture kept. */
export async function unpacked(p: KeptPicture): Promise<Pixels> {
  if (!(p instanceof Blob)) return p;
  const bmp = await createImageBitmap(p, { colorSpaceConversion: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const d = ctx.getImageData(0, 0, c.width, c.height);
  return { width: d.width, height: d.height, data: d.data };
}
