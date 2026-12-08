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

describe('RTF and ODT pictures with Picture Format effects', () => {
  const PNG_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  async function docWith(fx: object) {
    const { newDocument, objectRun, paraFromStyle, runStyleOf } = await import('../src/document/document');
    const rt = await import('../src/richtext');
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N = paraFromStyle(d.styles.Normal, {});
    return { ...d, runs: rt.normalizeRuns([objectRun(1, n)]), paras: [N], objects: { 1: { kind: 'picture' as const, src: PNG_URL, w: 72, h: 72, px: { w: 1, h: 1 }, fx } } } as never;
  }
  // a PNG made for the effects-applied picture, told apart by its bytes
  const MARK = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xab, 0xcd, 0xef]);

  it('RTF writes the picture with its shape cut worked in, and leaves it out when that can\'t be made', async () => {
    const { writeRtf, EFFECTS_PICTURE_NOTE } = await import('../src/io/rtf');
    const t = await docWith({ shape: 'ellipse' });
    const withFx = new TextDecoder().decode(await writeRtf(t, { effectsPicture: async () => MARK }));
    expect(withFx).toContain('abcdef');
    const notes: string[] = [];
    const without = new TextDecoder().decode(await writeRtf(t, { warn: (n) => notes.push(n) }));
    expect(without).not.toContain('\\pict');
    expect(notes).toContain(EFFECTS_PICTURE_NOTE);
  });

  it('a shape the library can\'t cut leaves the picture out rather than save it whole', async () => {
    const { writeRtf, EFFECTS_PICTURE_NOTE } = await import('../src/io/rtf');
    const notes: string[] = [];
    const out = new TextDecoder().decode(await writeRtf(await docWith({ shape: 'noSuchShape' }), { effectsPicture: async () => MARK, warn: (n) => notes.push(n) }));
    expect(out).not.toContain('\\pict');
    expect(notes).toContain(EFFECTS_PICTURE_NOTE);
  });

  it('ODT does the same', async () => {
    const { writeOdt } = await import('../src/io/odt');
    const { unzipSync } = await import('fflate');
    const t = await docWith({ shape: 'ellipse' });
    const files = unzipSync(await writeOdt(t, { effectsPicture: async () => MARK }));
    expect(Object.entries(files).some(([n, b]) => n.startsWith('Pictures/') && b.length === MARK.length && b[8] === 0xab)).toBe(true);
    const plain = unzipSync(await writeOdt(t, {}));
    expect(Object.keys(plain).some((n) => n.startsWith('Pictures/'))).toBe(false);
  });
});
