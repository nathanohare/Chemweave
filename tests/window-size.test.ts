// @vitest-environment jsdom
// Developer ▸ Window Size…: the sizes offered and what happens in a browser, where the window a
// page is in cannot be resized (window.resizeTo only works on a window the page opened:
// https://developer.mozilla.org/en-US/docs/Web/API/Window/resizeTo).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOW_SIZES, setWindowSize, sizeLabel } from '../src/ui/window-size';
import conf from '../src-tauri/tauri.conf.json';

afterEach(() => vi.restoreAllMocks());

describe('Window Size', () => {
  it('starts at the desktop app\'s own minimum and names each size once', () => {
    const w = (conf as { app: { windows: { minWidth: number; minHeight: number }[] } }).app.windows[0];
    expect([WINDOW_SIZES[0].width, WINDOW_SIZES[0].height]).toEqual([w.minWidth, w.minHeight]);
    expect(sizeLabel({ width: 1366, height: 768, name: 'A 1366 × 768 laptop screen' })).toBe('A 1366 × 768 laptop screen');
    expect(sizeLabel({ width: 1920, height: 1080, name: 'A full HD screen' })).toBe('1920 × 1080: A full HD screen');
  });

  it('opens the app again in a window of that size in a browser, and says when pop-ups are blocked', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    expect(await setWindowSize(1024, 768)).toMatch(/new window of about 1024 × 768/);
    expect(open).toHaveBeenCalledWith(location.href, '_blank', 'popup,width=1024,height=768');
    open.mockReturnValue(null);
    expect(await setWindowSize(800, 500)).toMatch(/blocked/);
  });
});
