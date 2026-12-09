// @vitest-environment jsdom
//
// Touch pan and pinch on the canvas move the view the renderer shows now. Restoring a tab or a
// view (and zooming, fitting, the Settings shortcut sandbox) puts a new view object in the
// renderer's place; fingers must move that one, not the view the editor started with.

import { describe, it, expect, afterEach } from 'vitest';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

window.requestAnimationFrame = () => 0;

let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; });

function setup() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(new Doc(), r, host);
  last = ed;
  ed.setTool('select');
  const ev = (type: string, pointerId: number, pointerType: string, x: number, y = 100) =>
    overlay.dispatchEvent(new PointerEvent(type, { pointerId, pointerType, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  // a pen seen first: every finger pans and pinches
  ev('pointerdown', 9, 'pen', 500, 500);
  ev('pointerup', 9, 'pen', 500, 500);
  return { r, ev };
}

describe('touch pan and pinch after the view is restored', () => {
  it('pans the view the renderer shows now', () => {
    const { r, ev } = setup();
    r.view = { ox: 10, oy: 20, scale: 1 };
    ev('pointerdown', 1, 'touch', 100);
    ev('pointermove', 1, 'touch', 160, 130);
    expect(r.view.ox).toBe(70);
    expect(r.view.oy).toBe(50);
    ev('pointerup', 1, 'touch', 160, 130);
  });

  it('pinches the view the renderer shows now', () => {
    const { r, ev } = setup();
    r.view = { ox: 0, oy: 0, scale: 1 };
    ev('pointerdown', 1, 'touch', 100); ev('pointerdown', 2, 'touch', 200);
    // the two fingers spread to twice as far apart: the view zooms in two times
    ev('pointermove', 1, 'touch', 50); ev('pointermove', 2, 'touch', 250);
    expect(r.view.scale).toBeCloseTo(2, 6);
    ev('pointerup', 1, 'touch', 50); ev('pointerup', 2, 'touch', 250);
  });
});
