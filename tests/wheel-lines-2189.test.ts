// @vitest-environment jsdom
//
// The mouse wheel in the 3-D Model window. Some browsers count its turns in lines, not pixels (WheelEvent.deltaMode, UI Events):
// one line is 16 pixels, as on a page or a sheet. The molecule is water, with a made-up geometry.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Viewer3d } from '../src/ui/viewer3d';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box')) d.remove(); });

describe('The wheel in the 3-D Model window', () => {
  it('zooms as far when its turns are counted in lines', () => {
    const v = new Viewer3d(vi.fn()), priv = v as unknown as { canvas: HTMLCanvasElement; zoom: number };
    v.show({ atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }], conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 0 }] }, 'Water', () => {});
    const after = (init: WheelEventInit) => { priv.zoom = 1; priv.canvas.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...init })); return priv.zoom; };
    const pixels = after({ deltaY: -48 });
    expect(pixels).toBeGreaterThan(1.05);
    expect(after({ deltaY: -3, deltaMode: 1 })).toBe(pixels);
  });
});
