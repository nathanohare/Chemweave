// @vitest-environment jsdom
//
// Unassign in Keyboard Shortcuts on a keyboard whose key had another name before (coordinators issue 2490).
import { describe, expect, it } from 'vitest';
import { chordOf, Keymap, type KeyPress } from '../src/editor/keymap';

describe('Unassign in Keyboard Shortcuts', () => {
  // a German keyboard's - key, where a US one has /: Alt+/ before
  const minus = { key: '-', code: 'Slash', ctrlKey: false, altKey: true, metaKey: false, shiftKey: false } as KeyPress;
  it('does not bring back a shortcut kept under the key’s old name, also after the keys are saved', () => {
    const chord = chordOf(minus)!;
    expect(chord).toBe('Alt+-');
    const km = new Keymap({ command: { 'Alt+/': 'command save' } });
    expect(km.lookup('command', chord, minus)).toBe('command save');
    km.bind('command', chord, 'command print', minus);
    // (as the Unassign button does, with no key pressed)
    km.bind('command', chord, null);
    expect(km.lookup('command', chord, minus)).toBeUndefined();
    expect(km.isDefault('command', chord)).toBe(true);
    expect(new Keymap(km.overrides()).lookup('command', chord, minus)).toBeUndefined();
    // (the older shortcut is still there under its own name)
    expect(km.lookup('command', 'Alt+/')).toBe('command save');
  });
  it('and putting an action back to its keys does not either', () => {
    const chord = chordOf(minus)!, km = new Keymap({ command: { 'Alt+/': 'command save' } });
    km.bind('command', chord, 'command print', minus);
    km.resetAction('command', 'command print');
    expect(km.lookup('command', chord, minus)).toBeUndefined();
  });
  it('a file of thousands of shortcuts is read in no time', () => {
    const many: Record<string, string | null> = {};
    for (let i = 0; i < 20000; i++) many[`Alt+${i}-`] = null; // bounded: a fixed count
    const at = performance.now();
    new Keymap({ command: many });
    expect(performance.now() - at).toBeLessThan(1500);
  });
  it('writes nothing down where there is no older shortcut', () => {
    const km = new Keymap({ command: { 'Alt+-': 'command print' } });
    km.bind('command', 'Alt+-', null);
    expect(km.overrides()).toEqual({});
  });
});
