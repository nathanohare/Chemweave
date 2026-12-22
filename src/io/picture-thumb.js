// Thumbnails of pictures, to know a picture copied here when it is pasted back (the system
// clipboard may write it again, so its bytes can't be compared).
const THUMB = 32;
/**
 * A 32×32 thumbnail of a picture, over white (or `bg`), as RGB values: a picture pasted back is known as the
 * one copied by its size and this, since a picture of the same size is often another picture, and
 * the system clipboard may write the PNG again (so its bytes can't be compared). Null without a canvas.
 */
export function pictureThumb(src, bg = '#fff') {
    try {
        const c = document.createElement('canvas');
        c.width = c.height = THUMB;
        const g = c.getContext('2d');
        if (!g)
            return null;
        g.fillStyle = bg;
        g.fillRect(0, 0, THUMB, THUMB);
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, 0, THUMB, THUMB);
        const d = g.getImageData(0, 0, THUMB, THUMB).data, out = [];
        for (let i = 0; i < d.length; i += 4)
            out.push(d[i], d[i + 1], d[i + 2]);
        return out;
    }
    catch {
        return null;
    }
}
/** pictureThumb of a pasted PNG or other picture (null when it can't be read). */
export async function pastedPictureThumb(bytes, mime) {
    try {
        const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
        try {
            return pictureThumb(bmp);
        }
        finally {
            bmp.close();
        }
    }
    catch {
        return null;
    }
}
/**
 * The thumbnails a copied picture is known by: over white, and over black, since some system
 * clipboards put a picture's see-through parts back as black.
 */
export function copiedThumbs(src) {
    const w = pictureThumb(src), b = pictureThumb(src, '#000');
    return w && b ? [w, b] : null;
}
/**
 * Are two thumbnails the same picture? Every value close (a little allowed for a color profile or
 * rounding): line drawings on white differ in few places, so an average would call two of them the same.
 */
export function sameThumb(a, b) {
    if (a.length !== b.length || !a.length)
        return false;
    for (let i = 0; i < a.length; i++)
        if (Math.abs(a[i] - b[i]) > 12)
            return false;
    return true;
}
