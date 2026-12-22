// @vitest-environment jsdom
//
// Keyboard Shortcuts, recording a key (coordinators #1485): on a German keyboard the - key was once
// called Ctrl+/. Save was put on it then; now it is recorded for its default, Zoom Out.

import { it, expect, beforeAll } from 'vitest';
import { keymap } from '../src/editor/keymap';
import { HotkeysDialog } from '../src/ui/hotkeys-dialog';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
});

it('a key recorded for its default command does it, though an older shortcut is on the key', () => {
  const dialog = new HotkeysDialog({
    mac: false, location: async () => 'memory', exportKeys: () => {}, importKeys: () => {},
    keepHotspot: { get: () => true, set: () => {} }, stickyHotspot: { get: () => true, set: () => {} },
  } as never) as unknown as { recording: unknown; onRecordKey(e: KeyboardEvent): void };
  keymap.setOverrides({ command: { 'Ctrl+/': 'command save' } });
  try {
    const minus = new KeyboardEvent('keydown', { key: '-', code: 'Slash', ctrlKey: true, cancelable: true });
    expect(keymap.lookup('command', 'Ctrl+-', minus)).toBe('command save');
    dialog.recording = { ctx: 'command', action: 'command zoom-out', button: document.createElement('button') };
    dialog.onRecordKey(minus);
    expect(keymap.lookup('command', 'Ctrl+-', minus)).toBe('command zoom-out');
  } finally { keymap.setOverrides({}); }
});
