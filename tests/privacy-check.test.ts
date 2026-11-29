// The privacy check (standing rule R17, scripts/privacy-check.mjs): planted names, addresses,
// home folders and Office authors are found; placeholders are not. The words planted here are
// made up and passed in as extra hashes, as CI passes the PRIVACY_TERMS secret.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { extraHashes, hashWord, officeProblems, pngText, textProblems } from '../scripts/privacy-check.mjs';

const extra: Set<string> = extraHashes('Zorblax Quindle');
// the planted address and folder name are put together here, so the check of this file doesn't find them
const AT = '@';
const WHO = ['zq', 'x42'].join('');

describe('privacy check', () => {
  it('finds a word from the private list, in any case and with an apostrophe s', () => {
    expect(textProblems('// as zorblax drew it', 'a.ts', extra)).toHaveLength(1);
    expect(textProblems("QUINDLE's pick", 'a.ts', extra)[0]).toMatch(/^a\.ts:1: a word on the private list/);
    expect(textProblems('quindles and zorblaxes', 'a.ts', extra)).toEqual([]);
  });

  it('never prints the private word itself', () => {
    expect(textProblems('zorblax', 'a.ts', extra)[0]).not.toContain('zorblax');
    expect(textProblems('zorblax', 'a.ts', extra)[0]).toContain(hashWord('zorblax'));
  });

  it('finds email addresses but not example ones', () => {
    expect(textProblems(`mail zq123${AT}realmail.edu please`, 'a.ts')).toHaveLength(1);
    expect(textProblems('robin@example.org, a@b.org, name@university.edu, icon-128x128@2x.png', 'a.ts')).toEqual([]);
  });

  it('finds a home folder with a real-looking name, not a placeholder', () => {
    expect(textProblems(`C:\\Users\\${WHO}\\Documents\\a.cdxml`, 'a.ts')).toHaveLength(1);
    expect(textProblems(`open('/home/${WHO}/work/b')`, 'a.ts')).toHaveLength(1);
    expect(textProblems(`file:///Users/${WHO}/Desktop/a.js`, 'a.ts')).toHaveLength(1);
    expect(textProblems('C:\\Users\\you\\Chemweave corpus and /home/user/x and /Users/jdoe/a', 'a.ts')).toEqual([]);
  });

  it('reads Office files: an author or company filled in, and names in the parts', () => {
    const core = '<cp:coreProperties><dc:creator>Zq Person</dc:creator><cp:lastModifiedBy>openpyxl</cp:lastModifiedBy></cp:coreProperties>';
    const zip = zipSync({ 'docProps/core.xml': strToU8(core), 'word/document.xml': strToU8('<w:t>Thanks to Zorblax</w:t>') });
    const got: string[] = officeProblems(zip, 'x.docx', extra);
    expect(got.some((p) => p.includes('dc:creator is filled in'))).toBe(true);
    expect(got.some((p) => p.includes('lastModifiedBy'))).toBe(false);
    expect(got.some((p) => p.startsWith('x.docx!word/document.xml:1: a word on the private list'))).toBe(true);
  });

  it('reads the text chunks of a PNG', () => {
    const chunk = (type: string, body: string): number[] => {
      const b = [...Buffer.from(body, 'latin1')];
      return [0, 0, (b.length >> 8) & 255, b.length & 255, ...Buffer.from(type, 'latin1'), ...b, 0, 0, 0, 0];
    };
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('tEXt', 'Author\0Zorblax'), ...chunk('IEND', '')]);
    expect(pngText(png)).toContain('Author Zorblax');
    expect(textProblems(pngText(png), 'p.png', extra)).toHaveLength(1);
  });
});
