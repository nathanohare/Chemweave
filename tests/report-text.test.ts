// What a problem report says of errors (src/report-text.ts): where the fault is, and nothing of what
// a person typed or opened. The structures are aspirin and butan-1-ol.

import { describe, it, expect } from 'vitest';
import { commandWord, forReport } from '../src/report-text';

describe('what a report leaves out', () => {
  it('lets no name through, whatever is round it', () => {
    // each has the word SECRET where a person's own name for something would be
    for (const t of [
      'Could not read SECRET.cdxml: denied', 'Could not open SECRET.cdxml.', 'Could not open SECRET (2).docx', 'Could not open SECRET [v2].cdxml.bak', 'Could not open My SECRET notes.xlsb',
      'D:\\SECRET folder\\data', '~/SECRET project/data', '\\\\server\\SECRET share\\a b.xlsx gone', 'https://example.org/SECRET/x?q=SECRET',
      'Cannot find style "SECRET": using default', '{"name": "SECRET"}', "'SECRET's method'", '`SECRET`', '«SECRET»', '„SECRET“', '“SECRET', 'no sheet called SECRET.',
      'Unexpected token \'S\', "SECRET\nSECRET" is not valid JSON', 'at SECRET:3:14', 'at D:\\SECRET\\x.cdxml:3:14', 'SECRET@example.org:1:2', 'jdoe-SECRET', 'SECRET_2', 'SECRET’s',
      'Error: SECRET is not defined', '2026-01-05 12:00:00 ERROR SECRET', '=== Started SECRET ===',
    ]) expect(forReport(t), t).not.toMatch(/SECRET/i);
  });
  it('takes out structures and compound numbers', () => {
    expect(forReport('SMILES Parse Error: CC(=O)Oc1ccccc1C(=O)O')).toBe('SMILES Parse Error: …');
    expect(forReport('InChI=1S/C9H8O4/c1-6(10)13 failed')).toBe('…');
    for (const t of ['bad CCCCO here', 'no compound 12 found', 'no compound 4b', '[Na+].[Cl-]', 'butan-1-ol', 'BSYNRYMUTXBXSQ-UHFFFAOYSA-N']) expect(forReport(t), t).not.toMatch(/CCCC|12|4b|Na|Cl|butan|BSYN/);
  });
  it('still says what happened, and to what kind of file', () => {
    expect(forReport('Could not open My new route.cdxml: access denied')).toBe('Could not open ….cdxml: access denied');
    expect(forReport('Unexpected token \'S\', "Example Lab" is not valid JSON')).toBe('Unexpected token … is not valid JSON');
    expect(forReport('TypeError: undefined is not an object (evaluating \'e.atoms.size\')')).toContain('e.atoms.size');
    expect(forReport('TypeError: this.x is not a function')).toBe('TypeError: this.x is not a function');
  });
  it('leaves out a name made of everyday words, in a path, a file\'s name or quotes', () => {
    // each has a word the program's own messages use too: "Design" where the person's name for something would be
    for (const t of [
      'Could not open C:\\Users\\jdoe\\Process Design\\Project Code 48217.chemsi: access denied', 'Could not open ~/Process Design/Project Code 48217.chemsi', 'Could not open Process Design/Project Code 48217.chemsi',
      'Could not save Project Design Code 48217.cdxml', 'Cannot read /home/jdoe/Project Design', 'no folder Process Design/Code 48217 here', 'No sheet named "Project Design 48217"', 'No style ‘Project Design’',
      "No style 'Project Design'", "No style 'Project's Design'", 'bad text "Project\nDesign code 48217\nDesign" here', 'No style "Project Design', 'file://server/Process Design/a', '\\\\server\\Project Design\\a.xlsx gone',
      'Could not copy a.cdxml to Project Design.cdxml',
    ]) expect(forReport(t), t).not.toMatch(/Design|Project|Process|48217/);
    expect(forReport('Project Code 48217')).toBe('Project Code …');
    expect(forReport('Could not open C:\\Process Design\\Project Code 48217.chemsi: access denied')).toBe('Could not open ….chemsi: access denied');
    // (a quote with no end stops at the log's next line)
    expect(forReport('No style "Project\n2026-01-05 12:00:00 ERROR RangeError: Invalid array length')).toBe('No style …\n2026-01-05 12:00:00 ERROR RangeError: Invalid array length');
  });
  it('keeps a name in the program\'s code only where the browser speaks of it, and never one read at the time', () => {
    for (const t of ["TypeError: Cannot read properties of undefined (reading 'mySecretKey')", "TypeError: Cannot set properties of undefined (setting 'c1ccccc1')", 'kinetics.secret is not a function TypeError', 'the TypeError in secret is not defined', "bad (evaluating 'secret.x') TypeError"]) {
      expect(forReport(t), t).not.toMatch(/secret|c1ccc/i);
    }
    for (const t of ['Uncaught (in promise) TypeError: a.b is not iterable', 'open files: TypeError: this.x is not a function', 'ReferenceError: drawAll is not defined', "TypeError: Cannot read properties of undefined (reading 'fileName')", 'exit code 3221225477', 'HTTP 503', 'denied (os error 5)', '=== Started 2026-01-05 12:00:00, Web version (beta) ===']) expect(forReport(t)).toBe(t);
  });
  it('keeps what says where the fault is', () => {
    for (const t of [
      'TypeError: Cannot read properties of null (reading \'length\')',
      '    at draw (main-abc.js:1:2)',
      '2026-01-05 12:00:00 ERROR (×2) RangeError: Maximum call stack size exceeded',
      '2026-01-05 12:00:00 NOTE (desktop app) page ended: out of memory',
      '=== Started 2026-01-05 12:00:00, Version 0.1.0 beta ===',
      'RangeError: Invalid array length',
      'Unexpected end of input at position 1000',
      'RuntimeError: memory access out of bounds'.replace('bounds', 'range'),
    ]) expect(forReport(t)).toBe(t);
    expect(forReport("thread 'main' panicked at src/lib.rs:4:5:")).toContain('panicked at …lib.rs:4:5');
    // the page's address goes, the place stays, as each browser writes it
    expect(forReport('    at new Drawing (http://tauri.localhost/assets/main-abc.js:1:2)')).toBe('    at Drawing (main-abc.js:1:2)');
    expect(forReport('at async http://tauri.localhost/assets/main.js:10:20')).toBe('    at (function) (main.js:10:20)');
    expect(forReport('draw@tauri://localhost/assets/main-abc.js:1:2')).toBe('    at draw (main-abc.js:1:2)');
  });
  it('is quick on a long line of anything', () => {
    const t = performance.now();
    for (const piece of ['a', '(', "'", 'a.', '1', '…, ', 'at x', 'reading ', '/a', '"', 'a.pdf ', 'open ', 'a: ', '‘']) forReport(piece.repeat(50_000));
    expect(performance.now() - t).toBeLessThan(5000);
  });
  it('keeps a command\'s own name and nothing given to it', () => {
    expect(commandWord('clean-up')).toBe('clean-up');
    expect(commandWord('style-id:My Style')).toBe('style-id');
    expect(commandWord('label Ph')).toBe('label');
    expect(commandWord('toolbox-own-my-ligands')).toBe('toolbox-own');
    expect(commandWord('My Style')).toBe('other');
  });
});
