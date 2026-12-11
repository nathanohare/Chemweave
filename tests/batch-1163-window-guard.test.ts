// @vitest-environment jsdom
//
// Batch #1163: the input guard put on the window once closing (or restarting for an update) has
// passed the unsaved-changes check.

import { describe, expect, it } from 'vitest';
import { blockWindowInput } from '../src/ui/window-guard';

describe('Closing the window ▸ input guard', () => {
  it('blockWindowInput stops edits while allowing matching restart dialog controls and restores on unblock', () => {
    const div = document.createElement('div');
    const dlg = document.createElement('dialog');
    dlg.className = 'update-restart';
    const btn = document.createElement('button');
    dlg.append(btn);
    document.body.append(div, dlg);
    const seen: string[] = [];
    div.addEventListener('click', () => seen.push('div'));
    btn.addEventListener('click', () => seen.push('btn'));
    const unblock = blockWindowInput(window, document, 'dialog.update-restart');
    div.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(seen).toEqual(['btn']);
    unblock();
    div.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(seen).toEqual(['btn', 'div']);
  });

});
