// Thumbnails of pictures, to know a picture copied here when it is pasted back (the system
// clipboard may write it again, so its bytes can't be compared).

const THUMB = 12;

/**
 * A 12×12 thumbnail of a picture, over white, as RGB values: a picture pasted back is known as the
 * one copied by its size and this, since a picture of the same size is often another picture, and
 * the system clipboard may write the PNG again (so its bytes can't be compared). Null without a canvas.
 */
export function pictureThumb(src: CanvasImageSource): number[] | null {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = THUMB;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, THUMB, THUMB);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, THUMB, THUMB);
    const d = g.getImageData(0, 0, THUMB, THUMB).data, out: number[] = [];
    for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]);
    return out;
  } catch {
    return null;
  }
}

/** pictureThumb of a pasted PNG or other picture (null when it can't be read). */
export async function pastedPictureThumb(bytes: Uint8Array, mime: string): Promise<number[] | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
    try { return pictureThumb(bmp); } finally { bmp.close(); }
  } catch {
    return null;
  }
}

/** Are two thumbnails the same picture (a small difference allowed for a color profile or rounding)? */
export function sameThumb(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length || !a.length) return false;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length <= 6;
}
