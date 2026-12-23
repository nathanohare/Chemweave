// @vitest-environment jsdom
//
// The two helpers behind the window fixes (coordinators #1518, #1525): where a pop-up goes, and
// waiting for a press to have its click before a window is drawn again.

import { describe, expect, it } from 'vitest';
import { afterPress } from '../src/ui/after-press';
import { popTop } from '../src/ui/popup-host';

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('popTop', () => {
  it('is below the button, above it when there is no room, never past the top', () => {
    expect(popTop({ top: 100, bottom: 120 }, 200)).toBe(124);
    expect(popTop({ top: innerHeight - 60, bottom: innerHeight - 40 }, 200)).toBe(innerHeight - 264);
    expect(popTop({ top: 100, bottom: 120 }, innerHeight)).toBe(8);
  });
});

describe('afterPress: a window drawn again only once a press has had its click', () => {
  it('runs at once with nothing pressed, and after the click while the mouse is down', async () => {
    const did: string[] = [];
    afterPress(() => did.push('now'));
    expect(did).toEqual(['now']);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    afterPress(() => did.push('drawn'));
    document.body.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    did.push('click');
    await tick();
    expect(did).toEqual(['now', 'click', 'drawn']);
  });
  it('does not wait for a press that ended while the app’s window was left', async () => {
    const did: string[] = [];
    const box = document.createElement('input');
    document.body.append(box);
    box.focus();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    // (the box pressed away from loses the keys: the press goes on)
    box.blur();
    afterPress(() => did.push('waited'));
    await tick();
    expect(did).toEqual([]);
    window.dispatchEvent(new Event('blur'));
    await tick();
    expect(did).toEqual(['waited']);
    afterPress(() => did.push('at once'));
    expect(did).toEqual(['waited', 'at once']);
  });
});
