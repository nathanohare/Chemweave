// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { ArrangeDialog } from '../src/ui/arrange-dialog';

const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
afterEach(() => {
  document.body.replaceChildren();
  if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', originalShowModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
});

it('dismisses the welcome card before opening Arrange Scheme', () => {
  const welcome = document.createElement('section');
  welcome.id = 'welcome';
  const close = document.createElement('button');
  close.id = 'welcome-close';
  close.addEventListener('click', () => { welcome.hidden = true; });
  welcome.append(close);
  document.body.append(welcome);
  const show = vi.fn(() => { expect(welcome.hidden).toBe(true); });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: show });
  new ArrangeDialog({ apply: () => false, undo: () => {} }).open();
  expect(show).toHaveBeenCalledOnce();
});

it('opens Arrange Scheme when there is no welcome card', () => {
  const show = vi.fn();
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: show });
  new ArrangeDialog({ apply: () => false, undo: () => {} }).open();
  expect(show).toHaveBeenCalledOnce();
});
