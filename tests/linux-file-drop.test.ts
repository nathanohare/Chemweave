// Files dropped on the Linux app: WebKitGTK gives the page no file and no path, so the app catches
// file drops itself there. Its window settings are a copy of the main ones (a platform file
// replaces the whole list of windows), so the copy must stay in step apart from that one switch.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const json = (f: string) => JSON.parse(readFileSync('src-tauri/' + f, 'utf8'));

describe('Linux: files dropped on the window', () => {
  it('the app catches file drops on Linux, and its window is otherwise the same as everywhere else', () => {
    const base = json('tauri.conf.json').app.windows;
    const linux = json('tauri.linux.conf.json').app.windows;
    expect(base).toHaveLength(1);
    expect(linux).toHaveLength(1);
    expect(base[0].dragDropEnabled).toBe(false);
    expect(linux[0].dragDropEnabled).toBe(true);
    expect({ ...linux[0], dragDropEnabled: false }).toEqual(base[0]);
  });

  it('the page opens the paths it is handed (main.ts listens for the app\'s drops on Linux)', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/onDragDropEvent/);
    expect(main).toMatch(/readPath\(path\)/);
  });
});
