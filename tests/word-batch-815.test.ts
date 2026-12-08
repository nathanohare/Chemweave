// Word, RTF and ODT batch (1 of 5), coordinators #815: a .doc file's endnotes and comments, which
// aren't read, are said to be left out instead of vanishing unsaid. Files are built here in code.

import { describe, it, expect } from 'vitest';
import { makeDoc } from './doc-binary-maker';
import { readDoc } from '../src/io/doc-binary';

describe('.doc endnotes and comments ([MS-DOC] 2.5.4 FibRgLw97 ccpEdn and ccpAtn)', () => {
  it('says endnotes and comments were left out', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'Body text.\r' }], [], undefined, { ccpAtn: 5, ccpEdn: 7 }));
    expect(warnings.join(' ')).toMatch(/Endnotes were left out/);
    expect(warnings.join(' ')).toMatch(/Comments were left out/);
  });

  it('says nothing when there are none', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'Body text.\r' }]));
    expect(warnings.join(' ')).not.toMatch(/Endnotes|Comments/);
  });
});
