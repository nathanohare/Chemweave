// @vitest-environment jsdom
//
// F5 while the File view covers the page (coordinators #2890).
import { expect, it } from 'vitest';
import { holdPageKeys } from '../src/ui/window-drop';

it('F5 doesn’t reload the page under the File view, and is left alone on the page', () => {
  document.body.innerHTML = '<div id="page"></div><div id="backstage" hidden><button>Save As</button></div>';
  const view = document.getElementById('backstage')!;
  const held = (init: KeyboardEventInit, at: Element): boolean => {
    window.addEventListener('keydown', holdPageKeys, { once: true });
    const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    at.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const f5: KeyboardEventInit[] = [{ key: 'F5' }, { key: 'F5', shiftKey: true }, { key: 'F5', ctrlKey: true }, { key: 'F5', ctrlKey: true, shiftKey: true }];
  expect(f5.map((k) => held(k, document.body))).toEqual([false, false, false, false]);
  view.hidden = false;
  for (const at of [document.body, view.querySelector('button')!]) expect(f5.map((k) => held(k, at))).toEqual([true, true, true, true]);
  // (the File view's own keys go on to it)
  expect([{ key: 'F6' }, { key: 'Tab' }, { key: 'p', ctrlKey: true }].map((k) => held(k, document.body))).toEqual([false, false, false]);
});
