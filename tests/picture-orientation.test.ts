import { describe, expect, it, vi } from 'vitest';
import type { Shape } from '../src/model';
import type { Pixels } from '../src/recognise/picture';
import { dataUrl } from '../src/render/images';
import { picturePixels, selectedPictures } from '../src/ui/import-structures';

const pixels = (width: number, gray: number[]): Pixels => ({
  width, height: gray.length / width,
  data: new Uint8ClampedArray(gray.flatMap((v) => [v, v, v, 255])),
});

const source = (mime: string) => dataUrl(Uint8Array.of(42), mime);
const picture: Shape = { id: 1, kind: 'picture', x1: 0, y1: 0, x2: 3, y2: 2,
  src: source('image/png') };

describe('Import Structures from Picture reads a picture flipped and turned as it is shown', () => {
  it.each(['image/png', 'image/svg+xml', 'image/x-emf'])('crops before flipping and rotating %s', async (mime) => {
    const [pic] = await selectedPictures([{ ...picture, src: source(mime),
      crop: { l: 0.25, t: 0, r: 0, b: 0 }, flipH: true, rot: 90 }]);
    const decode = vi.fn(async () => pixels(4, [1, 2, 3, 4, 5, 6, 7, 8]));
    expect(await picturePixels(pic, decode)).toEqual(pixels(2, [8, 4, 7, 3, 6, 2]));
    // (the crop leaves the whole height, so the picture is decoded at the usual 2000 pixels)
    expect(decode).toHaveBeenCalledWith(Uint8Array.of(42), mime, 2000);
  });

  it('mirrors vertically and combines two flips as a half turn', async () => {
    const decode = async () => pixels(3, [1, 2, 3, 4, 5, 6]);
    const [vertical, both] = await selectedPictures([{ ...picture, flipV: true }, { ...picture, flipV: true, flipH: true }]);
    expect(await picturePixels(vertical, decode)).toEqual(pixels(3, [4, 5, 6, 1, 2, 3]));
    expect(await picturePixels(both, decode)).toEqual(pixels(3, [6, 5, 4, 3, 2, 1]));
  });
});
