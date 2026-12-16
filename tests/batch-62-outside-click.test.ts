// @vitest-environment jsdom
//
// Batch 62 (coordinators #1205): a card left open in a window under the one in front, such as the
// Knowledge Base's Sources card opened by keyboard, no longer stops a click outside the window in
// front from closing it.

import { afterEach, beforeAll, expect, it } from 'vitest';

const tick = () => new Promise((r) => setTimeout(r, 0));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
  const g = await import('../src/ui/modal-guard');
  g.installModalGuard();
  await import('../src/ui/outside-click');
});

afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
});

function clickAt(on: Element, x: number, y: number): void {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }
}

function win(html: string): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
  document.body.append(d);
  d.showModal();
  return d;
}

it('closes the window in front on a click outside it, with a Sources card open in the window under it', async () => {
  // (the Knowledge Base, with its Sources card left showing)
  const kb = win('<h2>Knowledge Base</h2><button class="kb-sources-btn" aria-expanded="true">Sources</button><div class="info-pop kb-sources">Sources</div>');
  const front = win('<form method="dialog"><h2>Draw</h2><p class="ask-buttons"><button value="cancel">Cancel</button></p></form>');
  await tick();
  clickAt(front, 20, 20);
  await tick();
  expect(front.open).toBe(false);
  expect(kb.open).toBe(true);
});

it('still leaves the window open when the press closes a pop-up on the page', async () => {
  const front = win('<form method="dialog"><h2>Draw</h2><p class="ask-buttons"><button value="cancel">Cancel</button></p></form>');
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  document.body.append(menu);
  // (the menu closes itself from the page's own capturing listener, before the window hears the press)
  addEventListener('pointerdown', () => menu.remove(), { capture: true, once: true });
  await tick();
  clickAt(front, 20, 20);
  await tick();
  expect(front.open).toBe(true);
});

it('closes the window in front when a pinned tip in the window under it closes itself on the press', async () => {
  const under = win('<h2>Under</h2><div class="info-pop">A pinned tip</div>');
  const tip = under.querySelector('.info-pop')!;
  const front = win('<form method="dialog"><h2>Draw</h2><p class="ask-buttons"><button value="cancel">Cancel</button></p></form>');
  // (the tip closes itself from the page's own capturing listener, before the window hears the press)
  addEventListener('pointerdown', () => tip.remove(), { capture: true, once: true });
  await tick();
  clickAt(front, 20, 20);
  await tick();
  expect(front.open).toBe(false);
});
