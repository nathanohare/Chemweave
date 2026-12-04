// @vitest-environment jsdom
//
// What a new install starts with: the web version in Dark Gray with the one-row (Simplified) Canvas
// ribbon, the desktop app in Dark Gray with the Classic ribbon. A saved choice always wins.
import { describe, expect, it, vi } from 'vitest';

describe('the web version\'s defaults', () => {
  it('starts in Dark Gray with the Simplified ribbon', async () => {
    const { parseSettings } = await import('../src/settings');
    for (const text of [null, '', '{}']) {
      const s = parseSettings(text);
      expect(s.appTheme).toBe('darkgray');
      expect(s.canvasRibbon).toBe('simple');
      // the menus are in the File tab, as in Office (no menu bar)
      expect(s.menusInFile).toBe(true);
    }
    expect(parseSettings(JSON.stringify({ menusInFile: false })).menusInFile).toBe(false);
  });

  it('keeps a theme and a ribbon look that were chosen', async () => {
    const { parseSettings } = await import('../src/settings');
    const s = parseSettings(JSON.stringify({ appTheme: 'light', canvasRibbon: 'classic', webLook: 1 }));
    expect(s.appTheme).toBe('light');
    expect(s.canvasRibbon).toBe('classic');
    expect(parseSettings(JSON.stringify({ canvasRibbon: 'simple' })).canvasRibbon).toBe('simple');
  });

  it('moves settings saved before the new look to it once, and saves that it did', async () => {
    const { parseSettings, DEFAULT_SETTINGS } = await import('../src/settings');
    const old = parseSettings(JSON.stringify({ appTheme: 'system', canvasRibbon: 'classic', density: 'normal' }));
    expect(old.appTheme).toBe('darkgray');
    // (a Light or Dark theme was a choice: only the ribbon moves)
    for (const chosen of ['light', 'dark'] as const) {
      const kept = parseSettings(JSON.stringify({ appTheme: chosen, canvasRibbon: 'classic' }));
      expect(kept.appTheme).toBe(chosen);
      expect(kept.canvasRibbon).toBe('simple');
    }
    expect(old.canvasRibbon).toBe('simple');
    expect(old.density).toBe('normal');
    // what is saved from then on carries the mark, so a later choice of Classic or Light stays
    expect(old.webLook).toBe(2);
    expect(DEFAULT_SETTINGS.webLook).toBe(2);
    const later = parseSettings(JSON.stringify({ ...old, appTheme: 'light', canvasRibbon: 'classic' }));
    expect(later.appTheme).toBe('light');
    expect(later.canvasRibbon).toBe('classic');
  });
});

describe('the web version\'s Drawing Tools', () => {
  it('start floating flush at the top left of the drawing, with no dock beside them', async () => {
    const { parseSettings } = await import('../src/settings');
    const s = parseSettings('{}');
    expect(s.toolboxes.places.main).toMatchObject({ shown: true, dock: 'float', x: 0, corner: 'left' });
  });

  it('always float (never dock to an edge), while keeping any chosen floating coordinates', async () => {
    const { parseSettings, settingsText } = await import('../src/settings');
    const docked = { toolboxes: { places: { main: { shown: true, dock: 'left', x: 0, y: 0 } } } };
    const moved = parseSettings(JSON.stringify({ ...docked, webLook: 1 }));
    expect(moved.toolboxes.places.main).toMatchObject({ dock: 'float', corner: 'left' });
    // moved onto the canvas by hand: its floating coordinates stay across reloads
    moved.toolboxes.places.main = { ...moved.toolboxes.places.main, dock: 'float', x: 140, y: 180, corner: undefined };
    expect(parseSettings(settingsText(moved)).toolboxes.places.main).toMatchObject({ dock: 'float', x: 140, y: 180 });
    // an older settings file that saved dock: 'top' or 'left' migrates cleanly to floating
    expect(parseSettings(JSON.stringify({ toolboxes: { places: { main: { shown: true, dock: 'top', x: 0, y: 0 } } } })).toolboxes.places.main.dock).toBe('float');
  });
  it('saves WEB_LOOK in main.ts so saved preferences are never re-migrated on start (review of #781)', async () => {
    const { parseSettings, WEB_LOOK } = await import('../src/settings');
    const customFloat = { toolboxes: { places: { main: { shown: true, dock: 'float', x: 220, y: 160 } } } };
    expect(parseSettings(JSON.stringify({ ...customFloat, webLook: WEB_LOOK })).toolboxes.places.main).toMatchObject({ dock: 'float', x: 220, y: 160 });
    // main.ts writes the settings file itself (currentSettings): it must save WEB_LOOK, never a number of its own
    const { readFileSync } = await import('node:fs');
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/webLook: WEB_LOOK,/);
    expect(main).not.toMatch(/webLook: \d/);
  });
});

describe('the desktop app\'s defaults', () => {
  it('start in Dark Gray with the Classic ribbon and floating Drawing Tools', async () => {
    vi.resetModules();
    vi.doMock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
    const { parseSettings } = await import('../src/settings');
    const s = parseSettings('{}');
    expect(s.appTheme).toBe('darkgray');
    expect(s.canvasRibbon).toBe('classic');
    // the desktop app keeps its menu bar
    expect(s.menusInFile).toBe(false);
    expect(parseSettings(JSON.stringify({ menusInFile: true })).menusInFile).toBe(true);
    // Drawing Tools always floats at the top left in both desktop and web
    expect(s.toolboxes.places.main).toMatchObject({ dock: 'float', x: 0, corner: 'left' });
    expect(parseSettings(JSON.stringify({ toolboxes: { places: { main: { shown: true, dock: 'left', x: 0, y: 0 } } } })).toolboxes.places.main.dock).toBe('float');
    // the desktop app's saved choices are never moved
    const kept = parseSettings(JSON.stringify({ appTheme: 'light', canvasRibbon: 'classic' }));
    expect(kept.appTheme).toBe('light');
    expect(kept.canvasRibbon).toBe('classic');
    vi.doUnmock('@tauri-apps/api/core');
  });
});
