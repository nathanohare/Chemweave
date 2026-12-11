// @vitest-environment jsdom
// The welcome card is put away by any window opening (src/ui/window-open.ts, coordinators #1015):
// Arrange Scheme no longer clicks the card's own Close button, which counted the card as seen for good.
import { afterEach, expect, it, vi } from 'vitest';
import { ArrangeDialog } from '../src/ui/arrange-dialog';
import { installModalGuard } from '../src/ui/modal-guard';

// (loaded by a path Vite doesn't follow, so this file still loads on a base without it, for the fix-tests check)
const WINDOW_OPEN = '../src/ui/window-open';
const windowOpen = () => import(/* @vite-ignore */ WINDOW_OPEN) as Promise<typeof import('../src/ui/window-open')>;

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
installModalGuard();
afterEach(() => { document.body.replaceChildren(); });

it('puts the welcome card away as Arrange Scheme opens, without counting it as closed', async () => {
  const { onWindowOpen } = await windowOpen();
  const welcome = document.createElement('section');
  welcome.id = 'welcome';
  const close = document.createElement('button');
  close.id = 'welcome-close';
  const closed = vi.fn();
  close.addEventListener('click', closed);
  welcome.append(close);
  document.body.append(welcome);
  const stop = onWindowOpen(() => { welcome.hidden = true; });
  new ArrangeDialog({ apply: () => false, undo: () => {} }).open();
  expect(welcome.hidden).toBe(true);
  expect(closed).not.toHaveBeenCalled();
  expect(document.querySelector('dialog.arrange-dialog')?.hasAttribute('open')).toBe(true);
  stop();
});

it('opens Arrange Scheme when there is no welcome card', () => {
  new ArrangeDialog({ apply: () => false, undo: () => {} }).open();
  expect(document.querySelector('dialog.arrange-dialog')?.hasAttribute('open')).toBe(true);
});
