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
});
