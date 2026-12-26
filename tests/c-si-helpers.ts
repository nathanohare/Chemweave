// Shared set-up of the SI Project's c-si-*.test.ts files: what jsdom does not have, the private parts
// of a page, typing and clicking, and a folder on a full disk. Not a test itself.
import { vi } from 'vitest';
import type { SiProject } from '../src/si/project';

export type Any = Record<string, unknown>;
export type Fn = (...a: unknown[]) => unknown;
/** Something's private parts, to run the one under test. */
export const inside = (x: unknown): Record<string, Fn> & Any => x as Record<string, Fn> & Any;

/** Highlights, windows and canvases, enough of them for the SI Project's pages. */
export function browserParts(): void {
  const g = globalThis as unknown as Any;
  g.CSS = { highlights: new Map(), escape: (x: string) => x };
  g.Highlight = class extends Set<Range> {};
  const proto = HTMLDialogElement.prototype as unknown as Any;
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {}, set: () => true })) as never;
  (HTMLCanvasElement.prototype as unknown as Any).setPointerCapture = () => {};
}

export const set = (el: HTMLInputElement, value: string): void => { el.value = value; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true })); };
export const button = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === text).at(-1)!;

/** Every write of a text file whose path ends so fails, until the function given back is called. */
export const failing = (p: SiProject, end: string): (() => void) => {
  const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
  const mine = vi.spyOn(folder, 'writeText').mockImplementation(function (this: unknown, ...a: unknown[]) {
    return String(a[0]).endsWith(end) ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a);
  });
  return () => mine.mockRestore();
};
