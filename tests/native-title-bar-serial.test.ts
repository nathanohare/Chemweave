// @vitest-environment jsdom
//
// Two changes to the title bar made close together (View > Window and Colors > Title Bar in Menu
// Bar switched on and straight off) used to send their calls to the window mixed together on
// Linux: both set the decorations, then both told the window manager, so the window could end up
// with the decorations of one and the title-bar widget of the other. They now go one after the
// other.

import { describe, it, expect, vi, beforeAll } from 'vitest';

const events: string[] = [];
const later = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: { own?: boolean }) => {
    events.push(`${cmd}:${args?.own}:start`);
    await later(5);
    events.push(`${cmd}:${args?.own}:end`);
  },
}));
vi.mock('@tauri-apps/api/window', () => {
  const none = async () => () => {};
  const w = {
    setDecorations: async (on: boolean) => { events.push(`decorations:${on}:start`); await later(10); events.push(`decorations:${on}:end`); },
    isMaximized: async () => false, onResized: none, onMoved: none, onScaleChanged: none,
    innerPosition: async () => ({ x: 0, y: 0 }), innerSize: async () => ({ width: 0, height: 0 }),
    minimize: async () => {}, toggleMaximize: async () => {}, close: async () => {},
  };
  return { getCurrentWindow: () => w, availableMonitors: async () => [] };
});

let placeTitleBar: typeof import('../src/ui/title-bar').placeTitleBar;
let titleBarPlace: typeof import('../src/ui/title-bar').titleBarPlace;
beforeAll(async () => {
  Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
  document.body.innerHTML = '<header><h1 class="app-name">Chemweave</h1></header><div id="tabs"></div>';
  ({ placeTitleBar, titleBarPlace } = await import('../src/ui/title-bar'));
});

describe('title bar changes', () => {
  it('a second change waits for the first to finish asking the window', async () => {
    events.length = 0;
    const first = placeTitleBar('app');
    const second = placeTitleBar('system');
    // (what the menu reads for its next toggle is the latest wish at once)
    expect(titleBarPlace()).toBe('system');
    await Promise.all([first, second]);
    expect(events).toEqual([
      'decorations:false:start', 'decorations:false:end', 'linux_title_bar:true:start', 'linux_title_bar:true:end',
      'decorations:true:start', 'decorations:true:end', 'linux_title_bar:false:start', 'linux_title_bar:false:end',
    ]);
  });

  it('a change made with no menu bar to place in does not hold up the next one', async () => {
    events.length = 0;
    document.body.innerHTML = '';
    await placeTitleBar('app'); // (no header: nothing to do)
    document.body.innerHTML = '<header><h1 class="app-name">Chemweave</h1></header><div id="tabs"></div>';
    await placeTitleBar('system');
    expect(events).toContain('linux_title_bar:false:end');
  });
});
