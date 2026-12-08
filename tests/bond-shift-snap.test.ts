// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { Editor } from '../src/editor/editor';
import type { Vec } from '../src/geom';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it.each(['bond-single', 'bond-hapto'])('snaps %s with Shift during a free-angle drag', (tool) => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const lineTo = vi.fn<(x: number, y: number) => void>();
  const context = { beginPath: () => {}, moveTo: () => {}, lineTo, stroke: () => {},
    save: () => {}, restore: () => {}, setLineDash: () => {}, measureText: (text: string) => ({ width: text.length * 6 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const start = { x: 100, y: 100 }, end = { x: 160, y: 125 };
  const doc = new Doc();
  doc.bulk(() => { doc.addAtom(start.x, start.y); });
  const renderer = new Renderer(scene, overlay);
  const editor = new Editor(doc, renderer, host);
  editor.setTool(tool);
  editor.options.fixedAngles = false;
  editor.options.snapAngleStep = 30;
  const pointer = (type: string, at: Vec, keys: PointerEventInit = {}) => {
    const pos = renderer.toScreen(at);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse',
      bubbles: true, buttons: type === 'pointerup' ? 0 : 1, ...keys }));
  };
  const shift = (down: boolean) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: 'Shift', shiftKey: down }));
  const angle = (pt: Vec) => Math.atan2(pt.y - start.y, pt.x - start.x) * 180 / Math.PI;
  const pointerAngle = angle(end);
  const internals = editor as unknown as {
    drag: object;
    drawnSegment(): { b: Vec };
    drawPreview(ctx: CanvasRenderingContext2D, drag: object): void;
  };
  const previewAngle = () => {
    lineTo.mockClear();
    internals.drawPreview(context as unknown as CanvasRenderingContext2D, internals.drag);
    const [x, y] = lineTo.mock.calls[0];
    return angle({ x, y });
  };

  pointer('pointerdown', start);
  pointer('pointermove', end);
  expect(previewAngle()).toBeCloseTo(pointerAngle);
  shift(true);
  expect(previewAngle()).toBeCloseTo(30);
  if (tool === 'bond-single') expect(angle(internals.drawnSegment().b)).toBeCloseTo(30);
  shift(false);
  expect(previewAngle()).toBeCloseTo(pointerAngle);
  shift(true);
  pointer('pointerup', end, { shiftKey: true });
  expect(angle([...doc.atoms.values()][1])).toBeCloseTo(30);
  expect(doc.undo()).toBe(true);
  expect(doc.bonds.size).toBe(0);

  pointer('pointerdown', start);
  pointer('pointermove', end, { shiftKey: true, altKey: true });
  expect(previewAngle()).toBeCloseTo(pointerAngle);
  pointer('pointerup', end, { shiftKey: true, altKey: true });
  expect(angle([...doc.atoms.values()][1])).toBeCloseTo(pointerAngle);
  shift(false);
  editor.paused = true;
});

/** An editor on a jsdom canvas whose drawing calls are recorded. */
function setup(doc: Doc) {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const lineTo = vi.fn<(x: number, y: number) => void>();
  const context = { beginPath: () => {}, moveTo: () => {}, lineTo, stroke: () => {}, closePath: () => {},
    save: () => {}, restore: () => {}, setLineDash: () => {}, measureText: (text: string) => ({ width: text.length * 6 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const renderer = new Renderer(scene, overlay);
  const editor = new Editor(doc, renderer, host);
  const pointer = (type: string, at: Vec, init: PointerEventInit = {}) => {
    const pos = renderer.toScreen(at);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: pos.x, clientY: pos.y, pointerType: 'mouse',
      bubbles: true, buttons: type === 'pointerup' ? 0 : 1, ...init }));
  };
  return { renderer, editor, pointer, lineTo, context };
}

it('snaps a hapto bond drawn from a ring\'s middle with Shift during a free-angle drag', () => {
  const doc = new Doc();
  const centre = { x: 200, y: 200 }, L = doc.style.bondLength;
  doc.bulk(() => {
    const ids = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(centre.x + L * Math.cos(i * Math.PI / 3), centre.y + L * Math.sin(i * Math.PI / 3)).id);
    ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2));
  });
  const { editor, pointer } = setup(doc);
  editor.setTool('bond-hapto');
  editor.options.fixedAngles = false;
  editor.options.snapAngleStep = 30;
  const end = { x: centre.x + 4 * L * Math.cos(22 * Math.PI / 180), y: centre.y + 4 * L * Math.sin(22 * Math.PI / 180) };
  const metalAngle = () => {
    const m = [...doc.atoms.values()].find((a) => a.label === 'M')!;
    return Math.atan2(m.y - centre.y, m.x - centre.x) * 180 / Math.PI;
  };
  pointer('pointerdown', centre, { shiftKey: true });
  pointer('pointermove', end, { shiftKey: true });
  pointer('pointerup', end, { shiftKey: true });
  expect(metalAngle()).toBeCloseTo(30);
  expect(doc.undo()).toBe(true);
  pointer('pointerdown', centre);
  pointer('pointermove', end);
  pointer('pointerup', end);
  expect(metalAngle()).toBeCloseTo(22);
  editor.paused = true;
});

it('pans the view with two fingers after the view object was replaced', () => {
  const { renderer, editor } = setup(new Doc());
  // zooming and fitting put a new view object in place, as Settings' shortcut sandbox does when it is resized
  renderer.view = { scale: 1.5, ox: 100, oy: 100 };
  const overlay = renderer.overlay;
  const touch = (type: string, id: number, x: number, y: number) =>
    overlay.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, buttons: 1 }));
  touch('pointerdown', 1, 50, 50);
  touch('pointerdown', 2, 150, 50);
  touch('pointermove', 1, 80, 90);
  touch('pointermove', 2, 180, 90);
  expect(renderer.view).toMatchObject({ scale: 1.5, ox: 130, oy: 140 });
  editor.paused = true;
});
