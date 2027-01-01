// A picture file as a picture to send: drawn again, so that only what it shows goes, and not what else
// the file holds or what it is called.

import { PICTURE_LIMIT, pictureFromDataUrl, type Picture } from '../feedback';

/** The most pixels drawn (Safari leaves a larger canvas empty). */
const MAX_PIXELS = 16_000_000;

/**
 * The picture in `file`, turned the way it is shown, as a new PNG (a JPEG for a photo, or where the PNG would be too large),
 * made smaller until it can be sent. Null when it can't be read or drawn: the file itself is never sent instead.
 */
export async function redrawnPicture(file: Blob): Promise<Picture | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((done, failed) => { img.onload = () => done(); img.onerror = () => failed(new Error('unreadable')); img.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return null;
    let k = Math.min(1, Math.sqrt(MAX_PIXELS / (w * h)));
    for (let tries = 0; tries < 6; tries++, k *= 0.7) {
      for (const type of file.type === 'image/jpeg' ? ['jpeg'] : ['png', 'jpeg']) {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.floor(w * k));
        c.height = Math.max(1, Math.floor(h * k));
        const g = c.getContext('2d');
        if (!g) return null;
        // (a JPEG has nothing see-through: it would be black)
        if (type === 'jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
        g.drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL(`image/${type}`, 0.9);
        if (out.length * 0.75 > PICTURE_LIMIT) continue;
        return pictureFromDataUrl(out, out.startsWith('data:image/png') ? 'picture.png' : 'picture.jpg');
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
