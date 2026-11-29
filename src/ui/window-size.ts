// Developer ▸ Window Size…: the window set to a size people really use, to see how Chemweave looks
// there. The desktop app resizes its own window; a browser cannot resize the window a page is in,
// so on the web the app opens again in a new window of that size (a pop-up window can be sized).

import { isTauri } from '@tauri-apps/api/core';

export interface WindowSize { width: number; height: number; name: string }

/**
 * Sizes in CSS pixels (the window's inside, as the page sees it): whole screens people work on at
 * their usual scaling (a real window is a little smaller, for the title bar and taskbar), and the
 * desktop app's own minimum (src-tauri/tauri.conf.json minWidth and minHeight).
 */
export const WINDOW_SIZES: WindowSize[] = [
  { width: 800, height: 500, name: 'Smallest the desktop app allows' },
  { width: 1024, height: 768, name: 'iPad 9.7-inch, landscape' },
  { width: 1280, height: 720, name: 'A 1920 × 1080 laptop screen at 150% scaling' },
  { width: 1366, height: 768, name: 'A 1366 × 768 laptop screen' },
  { width: 1440, height: 900, name: 'MacBook Air 13-inch (2020) at its default scaling' },
  { width: 1920, height: 1080, name: 'A full HD screen' },
];

/** "1366 × 768: Laptop, 1366 × 768 screen" without saying the size twice. */
export function sizeLabel(s: WindowSize): string {
  const dims = `${s.width} × ${s.height}`;
  return s.name.includes(dims) ? s.name : `${dims}: ${s.name}`;
}

/** The window's size before Window Size first changed it (CSS pixels), to go back to; null until then. */
let before: { width: number; height: number } | null = null;
export function sizeBefore(): { width: number; height: number } | null { return before; }

/**
 * Set the window to `width` × `height` CSS pixels (its inside). `scale` is View ▸ Interface Size
 * (the page's zoom: a CSS pixel is that many of the system's points). Returns what happened, to
 * tell the person: the size the window really has, since a screen smaller than the size asked for,
 * or the app's smallest window, keeps it from that size.
 */
export async function setWindowSize(width: number, height: number, scale = 1): Promise<string> {
  if (isTauri()) {
    const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    before ??= { width: innerWidth, height: innerHeight };
    // a maximized or full-screen window keeps its size until it is a normal window again
    if (await w.isFullscreen()) await w.setFullscreen(false);
    if (await w.isMaximized()) await w.unmaximize();
    await w.setSize(new LogicalSize(Math.round(width * scale), Math.round(height * scale)));
    // the page sees its new size once the window has been laid out again
    await new Promise((r) => setTimeout(r, 250));
    const got = `${innerWidth} × ${innerHeight}`;
    const back = `Choose Window Size again to go back to ${before.width} × ${before.height}.`;
    return Math.abs(innerWidth - width) <= 1 && Math.abs(innerHeight - height) <= 1
      ? `The window is now ${got}. ${back}`
      : `Asked for ${width} × ${height}; the window is ${got} (the screen, or the app's smallest window, limits it). ${back}`;
  }
  const opened = window.open(location.href, '_blank', `popup,width=${width},height=${height}`);
  return opened
    ? `Opened Chemweave in a new window of about ${width} × ${height} (this window and its drawings stay as they are). A browser cannot resize the window a page is in.`
    : 'The browser blocked the new window: allow pop-up windows for this site and try again.';
}
