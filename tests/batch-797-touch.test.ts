// @vitest-environment jsdom
// A palm resting on the screen before the pen's first touch (coordinators #797, from #905)
import { describe, expect, it } from 'vitest';
import { installPenAndTouch } from '../src/editor/touch';

describe('a palm touch before the first pen event', () => {
  it('is taken back when the pen lands: its moves and release no longer reach the editor', () => {
    const el = document.createElement('div');
    document.body.append(el);
    let abandoned = 0;
    installPenAndTouch({ overlay: el, view: { ox: 0, oy: 0, scale: 1 }, requestScene: () => {}, abandonPress: () => { abandoned++; } });
    // the editor's own listeners, after touch.ts's
    const reached: string[] = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'lostpointercapture']) el.addEventListener(t, (e) => reached.push(`${t}:${(e as PointerEvent).pointerType}`));
    const ev = (type: string, id: number, kind: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    ev('pointerdown', 1, 'touch', 100); // the palm, before any pen: given to the editor
    ev('pointerdown', 2, 'pen', 300);
    reached.length = 0;
    ev('pointermove', 1, 'touch', 110);
    ev('pointermove', 2, 'pen', 310);
    ev('pointerup', 1, 'touch', 110);
    // the editor had captured the palm: losing that capture must not end the pen's stroke (#797 review)
    ev('lostpointercapture', 1, 'touch', 110);
    ev('pointerup', 2, 'pen', 320);
    expect(abandoned).toBe(1);
    expect(reached).toEqual(['pointermove:pen', 'pointerup:pen']);
    el.remove();
  });

  it("a finger that began a pinch before the pen doesn't end a later pen stroke when it lifts (#797 outside review)", () => {
    const el = document.createElement('div');
    document.body.append(el);
    installPenAndTouch({ overlay: el, view: { ox: 0, oy: 0, scale: 1 }, requestScene: () => {}, abandonPress: () => {} });
    const reached: string[] = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'lostpointercapture']) el.addEventListener(t, (e) => reached.push(`${t}:${(e as PointerEvent).pointerType}`));
    const ev = (type: string, id: number, kind: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    ev('pointerdown', 1, 'touch', 100); // first finger: given to the editor
    ev('pointerdown', 2, 'touch', 200); // second finger: a pinch
    ev('pointerup', 2, 'touch', 200);
    ev('pointerdown', 3, 'pen', 300);
    reached.length = 0;
    ev('lostpointercapture', 1, 'touch', 100); // the first finger lifts mid-stroke
    ev('pointerup', 3, 'pen', 320);
    expect(reached).toEqual(['pointerup:pen']);
    el.remove();
  });

  it('a palm whose capture is never lost does not swallow a later press with the same id (#797 review)', () => {
    const el = document.createElement('div');
    document.body.append(el);
    installPenAndTouch({ overlay: el, view: { ox: 0, oy: 0, scale: 1 }, requestScene: () => {}, abandonPress: () => {} });
    const reached: string[] = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'lostpointercapture']) el.addEventListener(t, (e) => reached.push(`${t}:${(e as PointerEvent).pointerType}`));
    const ev = (type: string, id: number, kind: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    ev('pointerdown', 1, 'touch', 100); // the palm, given to the editor, which never captured it
    ev('pointerdown', 2, 'pen', 300);
    ev('pointerup', 2, 'pen', 300);
    ev('pointerdown', 1, 'pen', 300); // a later press with the same id
    reached.length = 0;
    ev('lostpointercapture', 1, 'pen', 320);
    expect(reached).toEqual(['lostpointercapture:pen']);
    el.remove();
  });

  it('a later finger lifting during a pen stroke does not end it (#797 review)', () => {
    const el = document.createElement('div');
    document.body.append(el);
    installPenAndTouch({ overlay: el, view: { ox: 0, oy: 0, scale: 1 }, requestScene: () => {}, abandonPress: () => {} });
    const reached: string[] = [];
    for (const t of ['pointerdown', 'pointermove', 'pointerup', 'lostpointercapture']) el.addEventListener(t, (e) => reached.push(`${t}:${(e as PointerEvent).pointerType}`));
    const ev = (type: string, id: number, kind: string, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: kind, clientX: x, clientY: 100, bubbles: true, cancelable: true }));
    ev('pointerdown', 3, 'pen', 300);
    reached.length = 0;
    ev('pointerdown', 4, 'touch', 100); // a finger after the pen is seen: touch.ts captures it
    ev('pointerup', 4, 'touch', 100);
    ev('lostpointercapture', 4, 'touch', 100);
    ev('pointerup', 3, 'pen', 320);
    expect(reached).toEqual(['pointerup:pen']);
    el.remove();
  });
});

