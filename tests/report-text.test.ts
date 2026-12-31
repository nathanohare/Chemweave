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
      'Could not copy a.cdxml to Project Design.cdxml', 'Could not copy Process Design.chemsi to Project Code',
      // every way of ending a file's name, and of quoting one
      'Could not open Project Design.chemsi.', 'Project Code.chemsi.bak: access denied', 'could not rename project design.chemsi_old', 'Could not open Process Design.ppsx', 'Reaction Design Notes.key', 'Could not open Import Design.cdxml',
      'No style »Process Design«', 'No style ”Process Design”', 'No style ’Process Design’', 'No style ‚Process Design‘', 'No style 「Process Design」', "No style 'Students' Design Project' here", 'bad "3" Design Project" here',
      "Sheet 'Process\nDesign Project' is missing", 'Sheet ‘Process\nDesign Project’ is missing', '"Process\n    at a (b.js:1:2)\nDesign code"', 'No such file or directory: Process Design', 'No sheet called Process Design',
      // small letters too, where a name shows
      'Could not open project design.cdxml', 'Failed to find Design/a', 'Process Design: TypeError: x is not a function',
    ]) expect(forReport(t), t).not.toMatch(/Design|Code|48217|project design/);
    expect(forReport('Project Code 48217')).toBe('Project …');
    expect(forReport('Could not open C:\\Process Design\\Project Code 48217.chemsi: access denied')).toBe('Could not open ….chemsi: access denied');
    expect(forReport("Version 0.1.0, thread 'main' panicked at C:\\\\Users\\\\jdoe\\\\src\\\\main.rs:12:5:\nindex out of range: the length is 3 but Design")).toBe('panicked at main.rs:12:5:\nindex out of range: the length is …');
    // a name in small letters, after the word that says one comes, or one read at the time
    expect(forReport('no sheet called project data')).toBe('no sheet called …');
    expect(forReport('Compound code 12345')).toBe('Compound code …');
    expect(forReport("TypeError: Cannot read properties of undefined (reading 'project')")).not.toContain('project');
    // what looks like a step, a heading or a panic's place
    expect(forReport('Failed\nDesign.Code@example.com/Project.js:1:2')).not.toMatch(/Design|Project/);
    expect(forReport('=== Started 2026-01-05 12:00:00, Version Project Design 48217 ===')).not.toMatch(/Design|Project/);
    expect(forReport('project design: Error: could not open C:\\x.chemsi')).not.toContain('design');
    expect(forReport('=== Started 2026-01-05 12:00:00, Version design ===')).not.toContain('design');
    expect(forReport('Could not open Office Settings.cdxml: access denied')).toBe('Could not open ….cdxml: access denied');
    expect(forReport('panicked at src/lib.rs:4:5:\nDesign Project 48217')).toBe('panicked at lib.rs:4:5:\n…');
    expect(forReport("Failed to execute 'writeText' on 'Clipboard': Project Design")).not.toMatch(/Project|Design/);
    expect(() => forReport("Failed to execute 'writeText' on 'Clipboard': ".repeat(4000))).not.toThrow();
    expect(forReport('app fault: 0xC0000005 in Project Design.dll+0x10')).not.toContain('Design');
    // a log cut at its start, in the middle of a message
    expect(forReport('Design code" is missing\n2026-01-05 12:00:00 ERROR could not save')).not.toContain('Design');
    // messages known whole
    for (const t of ['app fault: 0xC0000005 in ntdll.dll+0x10', 'app fault: 0xC0000005 in the app+0x1A2B', 'called `Option::unwrap()` on a `None` value', 'index out of bounds: the len is 3 but the index is 5',
      'save: NotFoundError: A requested file or directory could not be found at the time an operation was processed.', 'This is not an Excel workbook (or it is damaged).', 'NMR prediction stopped unexpectedly.', 'SyntaxError: JSON Parse error: Unexpected EOF']) expect(forReport(t)).toBe(t);
    expect(forReport("NotAllowedError: Failed to execute 'writeText' on 'Clipboard': Document is not focused.")).toContain("'writeText' on 'Clipboard'");
    expect(forReport('RangeError: a\n    Editor/this.run/<@https://x.io/assets/main-a.js:1:2')).toContain('at Editor/this.run/< (main-a.js:1:2)');
    // (a quote with no end stops at the log's next line)
    expect(forReport('2026-01-05 11:59:59 ERROR No style "Project\n2026-01-05 12:00:00 ERROR RangeError: Invalid array length')).toBe('2026-01-05 11:59:59 ERROR No …\n2026-01-05 12:00:00 ERROR RangeError: Invalid array length');
  });
  it('keeps a name in the program\'s code only where the browser speaks of it, and never one read at the time', () => {
    for (const t of ["TypeError: Cannot read properties of undefined (reading 'mySecretKey')", "TypeError: Cannot set properties of undefined (setting 'c1ccccc1')", 'kinetics.secret is not a function TypeError', 'the TypeError in secret is not defined', "bad (evaluating 'secret.x') TypeError"]) {
      expect(forReport(t), t).not.toMatch(/secret|c1ccc/i);
    }
    for (const t of ['Uncaught (in promise) TypeError: a.b is not iterable', 'open files: TypeError: this.x is not a function', 'ReferenceError: drawAll is not defined', "TypeError: Cannot read properties of undefined (reading 'dataset')", 'exit code 3221225477', 'HTTP 503', 'denied (os error 5)', 'failed to read/write: permission denied', "TypeError: Cannot read properties of undefined (reading '0')", '=== Started 2026-01-05 12:00:00, Web version (beta) ===']) expect(forReport(t)).toBe(t);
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
      'RuntimeError: memory access out of bounds',
    ]) expect(forReport(t)).toBe(t);
    expect(forReport("thread 'main' panicked at src/lib.rs:4:5:")).toBe('panicked at lib.rs:4:5:');
    // the page's address goes, the place stays, as each browser writes it
    expect(forReport('    at new Drawing (http://tauri.localhost/assets/main-abc.js:1:2)')).toBe('    at Drawing (main-abc.js:1:2)');
    expect(forReport('at async http://tauri.localhost/assets/main.js:10:20')).toBe('    at (function) (main.js:10:20)');
    expect(forReport('draw@tauri://localhost/assets/main-abc.js:1:2')).toBe('    at draw (main-abc.js:1:2)');
  });
  it('is quick on a long line of anything', () => {
    const t = performance.now();
    for (const piece of ['a', '(', "'", 'a.', '1', '…, ', 'at x', 'reading ', '/a', '"', 'a.pdf ', 'open ', 'a: ', '‘', ':', '/·', '. ', '1 ', 'at x (']) forReport(piece.repeat(50_000));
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
