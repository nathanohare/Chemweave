// Copy as SVG leaves out a picture it can't draw without showing what its effects hide (#1147 outside review); in Document
// mode and in a sheet it says so, as the drawing's Copy as SVG does (#1147 outside review, round 3).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { missedPicturesNote } from '../src/io/clipboard';
describe('Copy as SVG of a figure in a document or a structure in a cell says when a picture was left out (#1147 outside review, round 3)', () => {
  // (main.ts runs the app when imported: its commands are checked from their source)
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const command = (head: string) => {
    const at = main.indexOf(head);
    expect(at).toBeGreaterThan(-1);
    return main.slice(at, main.indexOf('\n  },', at));
  };

  it('says how many pictures were omitted, and nothing when none were', () => {
    // (one note for every Copy as SVG since #1149: it doesn't call a picture left out for its effects a cropped one)
    expect(missedPicturesNote(0)).toBe('');
    expect(missedPicturesNote(1)).toContain('One');
    expect(missedPicturesNote(1)).toContain('was left out');
    expect(missedPicturesNote(2)).toContain('2 ');
    expect(missedPicturesNote(2)).toContain('were left out');
  });

  it('adds the note in Document mode and in a sheet, as the drawing\'s Copy as SVG does', () => {
    for (const head of ["'copy-svg': async () => {\n    const o = pickedFigure();", "'copy-svg': async () => {\n    const d = activeStructureDoc();"]) {
      const src = command(head);
      expect(src).toContain('return copySvgToShare(');
    }
    // (both copy through this, which adds it)
    const at = main.indexOf('function copySvgToShare(');
    expect(at).toBeGreaterThan(-1);
    expect(main.slice(at, main.indexOf('\n}\n', at))).toContain('missedPicturesNote(got.missed)');
  });
});
