// Deleting the only superscript or subscript character in the SI Live Preview and typing another in
// its place keeps it raised or lowered, even when both reach the stored text in one save.
import { describe, expect, it } from 'vitest';
import { EditLog, applyEdits } from '../src/si/preview-edit';

/** The stored text after Backspace then typing `typed` at [at, at+1) of the printed text `before`. */
function retyped(raw: string, before: string, at: number, typed: string): string | null {
  const log = new EditLog(), gone = before.slice(0, at) + before.slice(at + 1);
  log.add('x', { start: at, end: at + 1, typed: '' }, before, gone, { start: at, end: at + 1 });
  const now = gone.slice(0, at) + typed + gone.slice(at);
  log.add('x', { start: at, end: at, typed }, gone, now, { start: at, end: at });
  return applyEdits(raw, before, now, true, log.of('x'));
}

describe('retyping a superscript or subscript character', () => {
  it('stays raised', () => expect(retyped('10^{2} mol', '102 mol', 2, '3')).toBe('10^{3} mol'));
  it('stays lowered', () => expect(retyped('H_{2}O', 'H2O', 1, '3')).toBe('H_{3}O'));
  it('typing back the same character changes nothing', () => expect(retyped('H_{2}O', 'H2O', 1, '2')).toBe('H_{2}O'));
  it('stays raised when the new one is typed, taken back and typed again', () => {
    const log = new EditLog(), at = { start: 2, end: 3 }, none = { start: 2, end: 2 };
    log.add('x', { ...at, typed: '' }, '102 mol', '10 mol', at);
    log.add('x', { ...none, typed: '3' }, '10 mol', '103 mol', none);
    log.add('x', { ...at, typed: '' }, '103 mol', '10 mol', at);
    log.add('x', { ...none, typed: '4' }, '10 mol', '104 mol', none);
    expect(applyEdits('10^{2} mol', '102 mol', '104 mol', true, log.of('x'))).toBe('10^{4} mol');
  });
  it('a word typed where a raised digit was deleted is not raised', () => expect(retyped('10^{2} mol', '102 mol', 2, ' mol')).toBe('10 mol mol'));
});

describe('retyping after a mention', () => {
  it('stays raised', () => {
    // (the places in the preview count the mention's label; those of what is taken out don't)
    const log = new EditLog(), at = { start: 3, end: 4 }, none = { start: 3, end: 3 };
    log.add('x', { ...at, typed: '' }, '\ufffe102 mol', '\ufffe10 mol', { start: 2, end: 3 });
    log.add('x', { ...none, typed: '3' }, '\ufffe10 mol', '\ufffe103 mol', { start: 2, end: 2 });
    expect(log.of('x')!.steps).toHaveLength(1);
  });
});
