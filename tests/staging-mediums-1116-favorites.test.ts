// A shape's favorite applied to spreadsheet cells (coordinators #1111, outside review of #1116).
import { describe, expect, it } from 'vitest';
import { favoriteCellLook } from '../src/favorites';

describe('Format Favorites ▸ a shape favorite applied to cells', () => {
  it('does not give the text the same color as the fill', () => {
    // a filled shape with no fill color of its own: its fill and its look's color are the outline's
    const got = favoriteCellLook({ shape: { filled: true, color: '#2e75b6', lineWidth: 1 }, colour: { color: '#2e75b6' } } as never)!;
    expect(got.patch.fill).toBe('#2e75b6');
    expect(got.patch.color).toBeUndefined();
    // a text color set by hand is kept, and a look color unlike the fill too
    expect(favoriteCellLook({ shape: { filled: true, color: '#2e75b6' }, text: { run: { color: '#2e75b6' } } } as never)!.patch.color).toBe('#2e75b6');
    expect(favoriteCellLook({ shape: { filled: true, fillColor: '#ffd966', color: '#2e75b6' }, colour: { color: '#2e75b6' } } as never)!.patch.color).toBe('#2e75b6');
  });
});
