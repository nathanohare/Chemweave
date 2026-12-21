// scripts/change-wording-check.mjs: the UI wording rules on the change-file lines a branch adds.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { addedWordingProblems } from '../scripts/change-wording-check.mjs';

const diff = (file: string, lines: string[]) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,0 +2,${lines.length} @@\n${lines.join('\n')}\n`;
const found = (d: string) => addedWordingProblems(d).map((p) => p.found);

describe('the wording of added change-file lines', () => {
  it('is held to the words the app uses', () => {
    expect(found(diff('changes/a.md', ['+Fixed: Files: the program reads it again.', '+Fixed: Analysis: the mass is worked out once.']))).toEqual(['the program', 'worked out']);
    expect(found(diff('changes/a.md', ['+Fixed: Files: Chemweave reads a deck again.']))).toEqual([]);
  });
  it('leaves out lines taken away, other files, lines for contributors and labels as typed', () => {
    expect(found(diff('changes/a.md', ['-Fixed: Files: the program reads it again.', '+Under the hood: the caret test is worked out again.', '+Fixed: Canvas: the label CH2CH2 expands.']))).toEqual([]);
    expect(found(diff('changes/README.md', ['+Fixed: the program']))).toEqual([]);
    expect(found(diff('docs/a.md', ['+Fixed: the program']))).toEqual([]);
    expect(found('')).toEqual([]);
  });
  it('runs in precheck', () => {
    expect(readFileSync('scripts/precheck.mjs', 'utf8')).toMatch(/'scripts\/change-wording-check\.mjs', base\]/);
  });
});
