// The Sketch tool (freehand strokes read as bonds, rings and letters) and Pen Always Sketches were
// taken out. Settings saved while they were there must still open, and a key or toolbox entry that
// named the tool must do nothing rather than fail.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, exportText, importSettings, parseSettings, settingsText } from '../src/settings';
import { DEFAULT_KEYS, Keymap } from '../src/editor/keymap';

describe('settings saved while the Sketch tool was there', () => {
  const old = JSON.stringify({ ...JSON.parse(settingsText(DEFAULT_SETTINGS)), penSketch: true, touchMode: 'on' });

  it('open, keep the settings beside it, and drop Pen Always Sketches', () => {
    const s = parseSettings(old);
    expect(s.touchMode).toBe('on');
    expect('penSketch' in s).toBe(false);
    expect(settingsText(s)).not.toContain('penSketch');
  });

  it('import from a settings file', () => {
    const file = JSON.parse(exportText({ ...DEFAULT_SETTINGS, touchMode: 'on' }, new Date(0)));
    const put = (o: Record<string, unknown>): void => {
      for (const v of Object.values(o)) if (v && typeof v === 'object' && !Array.isArray(v)) put(v as Record<string, unknown>);
      if ('touchMode' in o) o.penSketch = true;
    };
    put(file);
    const got = importSettings(JSON.stringify(file), DEFAULT_SETTINGS);
    expect(got?.settings.touchMode).toBe('on');
    expect('penSketch' in got!.settings).toBe(false);
  });

  it('keep a key that was set to the tool from touching the other keys', () => {
    const k = new Keymap({ canvas: { 'Ctrl+Alt+J': 'tool sketch' } } as never);
    for (const ctx of Object.keys(DEFAULT_KEYS) as (keyof typeof DEFAULT_KEYS)[])
      for (const [chord, action] of Object.entries(DEFAULT_KEYS[ctx])) expect(k.lookup(ctx, chord)).toBe(action);
  });
});

describe('the Sketch tool', () => {
  it('is named nowhere in the menus, the guide or the app code', () => {
    for (const f of ['index.html', 'src/main.ts', 'src/settings.ts', 'src/editor/editor.ts', 'src/ui/touch-ui.ts', 'src/ui/tool-help.ts', 'docs/guide/keyboard-and-mouse.md'])
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/pen-?sketch|tool-sketch|sketcher|Always Sketches|\*\*Sketch\*\*/i);
  });
});
