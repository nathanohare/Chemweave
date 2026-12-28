// A boiling point in K or °F is kept when the °C reading after it is not known to be the same one (coordinators #2674).
import { describe, expect, it } from 'vitest';
import { tempCell } from '../src/kb/compounds';

// (no source needed: every number here is the example text's own, read back, or its °C from K or °F)
describe('a boiling point followed by another reading in °C', () => {
  it('is not replaced by one whose pressure is not the same temperature or cannot be read', () => {
    expect(tempCell('473.15 K at 760 mm Hg (30 °C)', 'bp')?.value).toBe(200);
    expect(tempCell('473.15 K at 760 mm Hg; 195 °C', 'bp')?.value).toBe(200);
  });

  it('keeps a reduced pressure said for the °C, and gives no number for one that cannot be read', () => {
    const got = tempCell('400 °F (200 °C) at 10 mm Hg', 'bp')!.value as number;
    expect(got).toBeGreaterThan(300);
    expect(tempCell('392 °F (202 °C) in vacuo', 'bp')?.value).toBeNull();
  });

  it('still takes the source\'s own °C for the same temperature', () => {
    expect(tempCell('473 K (200 °C)', 'bp')?.value).toBe(200);
  });
});
