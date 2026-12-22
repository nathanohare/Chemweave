// A canvas's picture as a data URL, or nothing when the browser won't make one.

/**
 * What is on a canvas as a PNG data URL, or null when the browser won't make one: a canvas past the
 * size it can write gives the text "data:," rather than an error (HTML Living Standard, toDataURL),
 * and one that may not be read throws. Kept or written into a file, "data:," is a broken picture, so a
 * canvas made into a picture comes through here or checks for itself. tests/canvas-url-1449.test.ts holds the few
 * that do neither: they only show the picture on screen.
 */
export const canvasPngUrl = (canvas: HTMLCanvasElement): string | null => canvasPictureUrl(canvas, 'image/png');

/** The same as another kind of picture, a JPEG say (`quality` 0 to 1); a browser that can't write that kind gives a PNG. */
export function canvasPictureUrl(canvas: HTMLCanvasElement, mime: 'image/png' | 'image/jpeg', quality?: number): string | null {
  try {
    const url = canvas.toDataURL(mime, quality);
    return url.startsWith('data:image/') ? url : null;
  } catch {
    return null;
  }
}
