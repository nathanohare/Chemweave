// @vitest-environment jsdom
//
// The privacy check (standing rule R17, scripts/privacy-check.mjs): planted names, addresses,
// home folders and Office authors are found; placeholders are not. The words planted here are
// made up and passed in as extra hashes, as CI passes the PRIVACY_TERMS secret.
import { describe, expect, it } from 'vitest';
import { deflateSync, gzipSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import * as check from '../scripts/privacy-check.mjs';
import { writePdf } from '../src/io/pdf';
import { PDF_FILE_NAME, pngWithDrawing, svgWithDrawing } from '../src/io/picture-drawing';
import { itemsToEmf, withDrawing } from '../src/render/emf';

const { extraHashes, hashWord, officeProblems, pngText, textProblems } = check;

const extra: Set<string> = extraHashes('Zorblax Quindle');
// the planted address and folder name are put together here, so the check of this file doesn't find them
const AT = '@';
const WHO = ['zq', 'x42'].join('');

describe('privacy check', () => {
  it('finds a word from the secret list, in any case and with an apostrophe s', () => {
    expect(textProblems('// as zorblax drew it', 'a.ts', extra)).toHaveLength(1);
    expect(textProblems("QUINDLE's pick", 'a.ts', extra)[0]).toMatch(/^a\.ts:1: a word from PRIVACY_TERMS/);
    expect(textProblems('quindles and zorblaxes', 'a.ts', extra)).toEqual([]);
  });

  it('never prints the private word itself', () => {
    expect(textProblems('zorblax', 'a.ts', extra)[0]).not.toContain('zorblax');
    expect(textProblems('zorblax', 'a.ts', extra)[0]).toContain(hashWord('zorblax'));
    for (const line of [`open /home/${'zorblax'}/work/a.js`, `C:\\Users\\${'zorblax'}\\a.js`, `mail zorblax${AT}realmail.edu`]) {
      const got = textProblems(line, 'a.ts', extra);
      expect(got, line).toHaveLength(2);
      expect(got.join(), line).not.toContain('zorblax');
    }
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
    expect(got.some((p) => p.startsWith('x.docx!word/document.xml:1: a word from PRIVACY_TERMS'))).toBe(true);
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

  it('reads the drawing kept inside an exported PNG, SVG, PDF or EMF, and a picture in an Office file', async () => {
    const chunk = (type: string, body: Uint8Array | number[]) => [0, 0, body.length >> 8 & 255, body.length & 255, ...Buffer.from(type), ...body, 0, 0, 0, 0];
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], size = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]), end = chunk('IEND', []);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const attached = (data: Uint8Array, mime = 'application/xml') => writePdf([{ w: 20, h: 20, items: [], origin: { x: 0, y: 0 } }], { title: 'a', attachments: [{ name: PDF_FILE_NAME, mime, data }] });
    const pictures = async (drawing: string): Promise<[string, Uint8Array][]> => [
      ['a.png', pngWithDrawing(Uint8Array.from([...signature, ...size, ...end]), drawing)],
      ['a.svg', strToU8(svgWithDrawing(svg, drawing))],
      ['a.svgz', gzipSync(svgWithDrawing(svg, drawing))],
      ['a.emf', withDrawing(itemsToEmf([], { x1: 0, y1: 0, x2: 20, y2: 20 }), drawing)],
      ['a.pdf', await attached(strToU8(drawing))],
      ['b.pdf', await attached(zipSync({ 'word/document.xml': strToU8(drawing) }), 'application/zip')],
      ['b.png', Uint8Array.from([...signature, ...size, ...chunk('zTXt', [...Buffer.from('Author\0\0'), ...deflateSync(Buffer.from(drawing))]), ...end])],
      ['a.cdxml', strToU8(`<CDXML><page><embeddedobject PNG="${Buffer.from(pngWithDrawing(Uint8Array.from([...signature, ...size, ...end]), drawing)).toString('hex')}"/></page></CDXML>`)],
    ];
    for (const [name, bytes] of await pictures('<CDXML Name="Zorblax scheme"><page/></CDXML>')) {
      const got = check.pictureProblems(bytes, name, extra);
      expect(got, name).toHaveLength(1);
      expect(got[0], name).toContain('a word from PRIVACY_TERMS');
      expect(got[0], name).not.toContain('Zorblax');
      expect(officeProblems(zipSync({ [`word/media/${name}`]: bytes }), 'x.docx', extra), name).toHaveLength(1);
    }
    for (const [name, bytes] of await pictures('<CDXML Name="Scheme 1"><page/></CDXML>')) expect(check.pictureProblems(bytes, name, extra), name).toEqual([]);
    // a picture's own text in an Office file
    expect(officeProblems(zipSync({ 'word/media/a.svg': strToU8('<svg><title>by Zorblax</title></svg>') }), 'x.docx', extra)).toHaveLength(1);
    // an Office file inside another
    expect(officeProblems(zipSync({ 'word/embeddings/a.xlsx': zipSync({ 'docProps/core.xml': strToU8('<a><dc:creator>Zq</dc:creator></a>') }) }), 'x.docx', extra)).toHaveLength(1);
  });

  it('reads a PDF\'s attached file that does not say that it is one, or has its length in another object', () => {
    const text = (w: string) => `endstream of notes by ${w}`;
    for (const [dictionary, more] of [['/Length 30', ''], ['/Length 7 0 R', '7 0 obj\n30\nendobj\n']]) {
      const pdf = (w: string, entry: string) => Buffer.from(`%PDF-1.7\n${more}5 0 obj\n<</Type/Filespec/F(a.txt)${entry}>>\nendobj\n6 0 obj\n<<${dictionary}>>\nstream\n${text(w).padEnd(30)}\nendstream\nendobj`);
      expect(check.pictureProblems(pdf('Zorblax', '/EF<</F 6 0 R>>'), 'a.pdf', extra), dictionary).toHaveLength(1);
      expect(check.pictureProblems(pdf('Anyone', '/EF<</F 6 0 R>>'), 'a.pdf', extra), dictionary).toEqual([]);
      // (a stream no file entry names is a page or a font)
      expect(check.pictureProblems(pdf('Zorblax', '/EF<</F 16 0 R>>'), 'a.pdf', extra), dictionary).toEqual([]);
    }
    // the file entry in a packed stream of objects, and the letters obj in the attached file's own entry
    const entry = deflateSync(Buffer.from('5 0 <</Type/Filespec/F(a.txt)/EF<</F 6 0 R>>>>'));
    const packed = (w: string) => Buffer.concat([Buffer.from(`%PDF-1.7\n3 0 obj\n<</Type/ObjStm/N 1/First 4/Length ${entry.length}>>\nstream\n`), entry, Buffer.from(`\nendstream\nendobj\n6 0 obj\n<</Desc(my.obj)/Length 30>>\nstream\n${text(w).padEnd(30)}\nendstream\nendobj`)]);
    expect(check.pictureProblems(packed('Zorblax'), 'a.pdf', extra)).toHaveLength(1);
    expect(check.pictureProblems(packed('Anyone'), 'a.pdf', extra)).toEqual([]);
  });

  it('reads an Office file kept whole in an object, and an SVG written with its signs as numbers', () => {
    const book = (w: string) => zipSync({ 'xl/sharedStrings.xml': strToU8(`<t>${w}</t>`) });
    const object = (w: string) => zipSync({ 'word/embeddings/oleObject1.bin': Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, ...Array(60).fill(0), ...book(w), ...Array(20).fill(0)]) });
    expect(officeProblems(object('Zorblax'), 'x.docx', extra)).toHaveLength(1);
    expect(officeProblems(object('Anyone'), 'x.docx', extra)).toEqual([]);
    for (const url of ['data:image/svg+xml,', 'data:image/svg+xml;charset=utf-8,']) {
      const svg = (w: string) => Buffer.from(`<svg><image href="${url}%3Csvg xmlns='a'%3E%3Ctitle%3E${w}%3C/title%3E%3C/svg%3E"/></svg>`);
      expect(check.pictureProblems(svg('Zorblax'), 'a.svg', extra), url).toHaveLength(1);
      expect(check.pictureProblems(svg('Anyone'), 'a.svg', extra), url).toEqual([]);
    }
  });

  it('prints no letters of an author who is on the secret list', () => {
    const got: string[] = officeProblems(zipSync({ 'docProps/core.xml': strToU8('<a><dc:creator>Zorblax</dc:creator></a>') }), 'x.docx', extra).filter((p: string) => p.includes('filled in'));
    expect(got).toHaveLength(1);
    expect(got[0]).not.toMatch(/zo/i);
  });

  it('reads a large picture, and passes the pixels of a PDF soon', () => {
    const from = performance.now();
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 14]), Buffer.from('tEXtAuthor\0Zorblax\0\0\0\0'), Buffer.alloc(6 << 20)]);
    for (const text of [`<CDXML><embeddedobject PNG="${png.toString('hex')}"/></CDXML>`, `<svg><image href="data:image/png;base64,${png.toString('base64')}"/></svg>`]) expect(check.pictureProblems(Buffer.from(text), 'a', extra)).toHaveLength(1);
    // dark gray, and the gray that is the letter "<"
    for (const gray of [0x55, 0x3c]) {
      const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<</Subtype/Image>>\nstream\n'), deflateSync(Buffer.alloc(800 * 600 * 3, gray)), Buffer.from('\nendstream\nendobj')]);
      expect(check.pictureProblems(pdf, 'a.pdf', extra)).toEqual([]);
    }
    expect(textProblems('U'.repeat(300_000), 'a.ts')).toEqual([]);
    expect(performance.now() - from).toBeLessThan(10_000);
    // pixels that read as an address are none
    const pixels = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<</Subtype/Image>>\nstream\n'), deflateSync(Buffer.from(`g7${AT}sW.Jp `.repeat(50))), Buffer.from('\nendstream\nendobj')]);
    expect(check.pictureProblems(pixels, 'a.pdf', extra)).toEqual([]);
  });
});
