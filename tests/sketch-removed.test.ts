// The Sketch tool (freehand strokes read as bonds, rings and letters) and Pen Always Sketches were
// taken out. Settings saved while they were there must still open, and a key or toolbox entry that
// named the tool must do nothing rather than fail.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, exportText, importSettings, parseSettings, settingsText } from '../src/settings';
import { DEFAULT_KEYS, Keymap } from '../src/editor/keymap';
import { parseQuick } from '../src/ui/quick-bar';
import { parseRibbons } from '../src/ui/ribbon-custom';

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

  it('drop its buttons from a ribbon changed by hand, and keep the others', () => {
    const r = parseRibbons({ slides: { own: { abc: { title: 'Mine', items: ['cmd:pen-sketch', 'cmd:clean-up'] } }, extra: { 'g:clipboard': ['cmd:tool-sketch', 'cmd:undo'], 'g:font': ['cmd:pen-sketch'] } } });
    expect(r.slides?.own?.abc.items).toEqual(['cmd:clean-up']);
    expect(r.slides?.extra).toEqual({ 'g:clipboard': ['cmd:undo'] });
  });

  it('give a key that was set to the tool back its usual tool', () => {
    // (x picks a tool of its own in empty space)
    const usual = DEFAULT_KEYS.space.x;
    expect(usual).toMatch(/^tool /);
    const k = new Keymap({ space: { x: 'tool sketch', 'Ctrl+Alt+J': 'tool sketch' } });
    expect(k.lookup('space', 'x')).toBe(usual);
    expect(k.lookup('space', 'Ctrl+Alt+J')).toBeUndefined();
    // (a key set to a tool that is still there is kept)
    expect(new Keymap({ space: { x: 'tool eraser' } }).lookup('space', 'x')).toBe('tool eraser');
  });

  it('lose its buttons on the Quick Access Toolbar, and keep the others', () => {
    expect(parseQuick(['save', 'pen-sketch', 'undo', 'tool-sketch'])).toEqual(['save', 'undo']);
  });

  it('lose its buttons in the toolboxes', () => {
    // withoutRetired is inside main.ts: its rule for a command is read from there
    const src = readFileSync('src/main.ts', 'utf8');
    const fn = src.slice(src.indexOf('function withoutRetired('), src.indexOf('function toolButton('));
    expect(fn.match(/RETIRED_COMMANDS\.has\(/g)).toHaveLength(2);
  });
});

describe('the Sketch tool', () => {
  it('is named nowhere in the menus, the guide or the app code', () => {
    for (const f of ['index.html', 'src/main.ts', 'src/settings.ts', 'src/editor/editor.ts', 'src/ui/touch-ui.ts', 'src/ui/tool-help.ts', 'docs/guide/keyboard-and-mouse.md'])
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/pen-?sketch|tool-sketch|sketcher|Always Sketches|\*\*Sketch\*\*/i);
  });
});
