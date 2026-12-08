import { describe, expect, it } from 'vitest';
import { nmrCommandBlock } from '../src/ui/nmr-command';

describe('NMR command availability', () => {
  it('identifies each requested command while the engine loads', () => {
    for (const [action, title] of [
      ['1H', 'Predict ¹H NMR'],
      ['13C', 'Predict ¹³C NMR'],
      ['check', 'Check NMR Data'],
    ] as const) {
      expect(nmrCommandBlock(action, true, { ready: false })).toEqual({
        title,
        message: 'The chemistry engine is still loading; try again in a moment.',
      });
    }
  });

  it('keeps the engine failure and explains where NMR is available', () => {
    const error = 'The chemistry engine could not load. Restart Chemweave to try again.';
    expect(nmrCommandBlock('check', true, { ready: false, error })).toEqual({
      title: 'Check NMR Data', message: error,
    });
    expect(nmrCommandBlock('1H', false, { ready: true })?.message)
      .toContain('desktop app');
    expect(nmrCommandBlock('13C', true, { ready: true })).toBeNull();
  });
});
