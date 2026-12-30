// @vitest-environment jsdom
//
// Pictures of an import waiting for the review window, packed past a limit (coordinators #2760).
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/recognise/picture';
import { pictureKeeper, unpacked } from '../src/ui/kept-pictures';

const picture = (n: number): Pixels => ({ width: n, height: 1, data: new Uint8ClampedArray(n * 4).fill(255) });

describe('the pictures of an import', () => {
  it('stay as they are up to the limit, and are packed past it', async () => {
    const keep = pictureKeeper(100, async (p) => new Blob([String(p.width)])), a = picture(20), b = picture(10), c = picture(5);
    expect(await keep(a)).toBe(a);
    expect(await ((await keep(b)) as Blob).text()).toBe('10');
    expect(await keep(c)).toBe(c);
    expect(await unpacked(a)).toBe(a);
  });
  it('stay as they are where one can\'t be packed', async () => {
    const a = picture(20);
    expect(await pictureKeeper(10, async () => null)(a)).toBe(a);
    expect(await pictureKeeper(10, async () => { throw new Error('no'); })(a)).toBe(a);
  });
});
