// scripts/change-wording-check.mjs: the UI wording rules on the change-file lines a branch adds.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { addedWordingProblems } from '../scripts/change-wording-check.mjs';

const diff = (file: string, lines: string[]) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,0 +2,${lines.length} @@\n${lines.join('\n')}\n`;
/** The file with the lines added, as the diff has them: from line 2, under a line that was there. */
const after = (lines: string[], first = '') => [first, ...lines.filter((l) => l.startsWith('+')).map((l) => l.slice(1))].join('\n');
const found = (d: string, text = after(d.split('\n').slice(4))) => addedWordingProblems(d, () => text).map((p) => p.found);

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
  it('leaves out what is inside a comment, also one opened or closed on another line', () => {
    const bad = '+Fixed: Files: the program reads it again.';
    expect(found(diff('changes/a.md', [bad]), after([bad], '<!-- not yet:') + '\n-->\n')).toEqual([]);
    expect(found(diff('changes/a.md', ['+<!--', bad, '+-->', '+Fixed: Files: a second program opens it.', '+Fixed: Analysis: the mass is worked out once.']))).toEqual(['worked out']);
    expect(found(diff('changes/a.md', ['+<!-- a note --> Fixed: Analysis: the mass is worked out once.']))).toEqual(['worked out']);
    // (an entry with a comment over two lines inside it is one entry, and the lines after it keep their numbers)
    expect(found(diff('changes/a.md', ['+Fixed: Files: the program <!-- a', '+b --> reads it again.', bad]))).toEqual(['the program', 'the program']);
    expect(found(diff('changes/a.md', ['+<!-- never closed', bad]))).toEqual([]);
  });
  it('checks only the added lines of a file', () => {
    expect(found(diff('changes/a.md', ['+Fixed: Files: a deck opens again.']), after(['+Fixed: Files: a deck opens again.'], 'Fixed: Files: the program reads it again.'))).toEqual([]);
  });
  it('runs in precheck', () => {
    expect(readFileSync('scripts/precheck.mjs', 'utf8')).toMatch(/'scripts\/change-wording-check\.mjs', base\]/);
  });
});
