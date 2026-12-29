// @vitest-environment jsdom
// The two faults What's New had before it became a window (it could not load in the desktop app, and a
// large update's list was cut), and one it shared with the User Guide. (Only what the code before had is imported, so both can fail on it.)
import { afterEach, beforeAll, expect, it, vi } from 'vitest';

vi.mock('../src/updates', async (orig) => ({ ...(await orig<typeof import('../src/updates')>()), appVersion: vi.fn(async () => '1.0.2') }));

import { UpdateUI } from '../src/ui/update-ui';
import { keyNotForPage } from '../src/ui/window-drop';

beforeAll(() => { Element.prototype.scrollIntoView ??= function () {}; });
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

const DATA = { versions: [
  { version: '1.0.2', date: '2020-01-02', changes: [[2, 'Canvas: Undo works.'], [2, 'Canvas: Redo works.']] },
  { version: '1.0.1', date: '2020-01-01', changes: [[0, 'Help: a list.']] },
] };
const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });

function app() {
  const openPage = vi.fn();
  return { openPage, ui: new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage, closing: async () => {} }) };
}

it("What's New opens in the app when its own files are all it can reach", async () => {
  vi.stubGlobal('fetch', async (url: string) => { if (/^https?:/.test(url)) throw new TypeError('Failed to fetch'); return json(DATA); });
  const { ui, openPage } = app();
  await ui.whatsNew();
  expect(openPage).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('Undo works.');
});

it("What's New lists a change that the release's notes left out", async () => {
  const releases = [{ tag_name: 'v1.0.2', body: '### Fixed\n\n- Canvas: Undo works.\n- …and 1 more (every one is in CHANGELOG.md)' }, { tag_name: 'v1.0.1', body: '### Added\n\n- Help: a list.' }];
  vi.stubGlobal('fetch', async (url: string) => json(/^https?:/.test(url) ? releases : DATA));
  const { ui } = app();
  await ui.whatsNew();
  expect(document.body.textContent).toContain('Undo works.');
  expect(document.body.textContent).toContain('Redo works.');
});

it('what is pasted in the User Guide window is not for the page behind it', () => {
  document.body.innerHTML = '<div class="guide-window" role="dialog"><div tabindex="-1"></div></div>';
  let not = false;
  window.addEventListener('paste', (e) => { not = keyNotForPage(e); }, { once: true });
  document.querySelector('[tabindex]')!.dispatchEvent(new Event('paste', { bubbles: true }));
  expect(not).toBe(true);
});
