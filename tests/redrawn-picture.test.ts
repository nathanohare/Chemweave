// @vitest-environment jsdom
// A picture file drawn again to be sent (src/ui/redrawn-picture.ts): what comes out is only ever the drawing.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { redrawnPicture } from '../src/ui/redrawn-picture';

const file = () => new File(['the file as it was'], 'J Doe.png', { type: 'image/png' });
const done: string[] = [];
/** A browser that reads pictures as `w` by `h` (not at all when 0), and draws `out(type, width)`. */
function browser(w: number, h: number, out: (type: string, width: number) => string) {
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLImageElement) { queueMicrotask(() => (w ? this.onload?.(new Event('load')) : this.onerror?.(new Event('error')))); });
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(w);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(h);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: () => done.push('white'), drawImage: () => done.push('picture') } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement, type?: string) { return out(type!, this.width); });
}
afterEach(() => { done.length = 0; vi.restoreAllMocks(); });

describe('a picture drawn again', () => {
  it('is on white, as the preview shows it, a PNG too', async () => {
    browser(10, 10, (type) => `data:${type};base64,AAAA`);
    expect((await redrawnPicture(file()))?.type).toBe('image/png');
    expect(done).toEqual(['white', 'picture']);
  });
  it('is nothing when the file can’t be read or drawn, never the file', async () => {
    browser(0, 0, () => 'data:,');
    expect(await redrawnPicture(file())).toBeNull();
    browser(10, 10, () => 'data:,');
    expect(await redrawnPicture(file())).toBeNull();
  });
  it('is a JPEG, then a smaller one, where it would be too large to send or to draw', async () => {
    const large = 'A'.repeat(4_100_000);
    browser(1000, 500, (type) => `data:${type};base64,${type === 'image/png' ? large : 'AAAA'}`);
    expect(await redrawnPicture(file())).toEqual({ name: 'picture.jpg', type: 'image/jpeg', data: 'AAAA', drawn: true });
    const drawn: number[] = [];
    browser(1000, 500, (type, width) => { drawn.push(width); return width > 800 ? 'data:,' : `data:${type};base64,AAAA`; });
    expect((await redrawnPicture(file()))?.name).toBe('picture.png');
    expect(drawn).toEqual([1000, 1000, 700]);
  });
});
