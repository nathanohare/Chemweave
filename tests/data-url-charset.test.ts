// @vitest-environment jsdom
//
// Data URLs with parameters before the data (RFC 2397: `data:image/svg+xml;charset=utf-8,...`)
// are read like any other. The stand-in for a PDF page that could not be drawn is one, and it
// used to be dropped when the document was saved as a Word or OpenDocument file.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { fromDataUrl } from '../src/render/images';
import { failedPage } from '../src/render/pdf-page';
import { writeDocx, type DocxDeps } from '../src/io/docx';
import { writeOdt, ODT_PICTURE_NOTE } from '../src/io/odt';
import { writeRtf, RTF_PICTURE_NOTE } from '../src/io/rtf';
import { playableUrl } from '../src/deck/media';
import { dataUrlBytes } from '../src/sheet/sheet-objects';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = {
  async picture() { return null; },
  async svgToPng() { return PNG; },
};

/** A one-paragraph document holding only a picture with this source. */
function withPicture(src: string): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  return {
    ...d,
    runs: [{ ...n, obj: 1, text: '￼' }],
    paras: [paraFromStyle(d.styles.Normal, {})],
    objects: { 1: { kind: 'picture', src, w: 120, h: 160, px: { w: 120, h: 160 } } },
  };
}

describe('data URLs with parameters', () => {
  it('reads a URL-encoded data URL with a charset parameter', () => {
    const got = fromDataUrl('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E');
    expect(got.mime).toBe('image/svg+xml');
    expect(new TextDecoder().decode(got.bytes)).toBe('<svg/>');
  });

  it('reads a base64 data URL with a parameter before ;base64', () => {
    const got = fromDataUrl(`data:image/svg+xml;charset=utf-8;base64,${btoa('<svg/>')}`);
    expect(got.mime).toBe('image/svg+xml');
    expect(new TextDecoder().decode(got.bytes)).toBe('<svg/>');
  });

  it('still reads plain data URLs', () => {
    expect(new TextDecoder().decode(fromDataUrl('data:text/plain,a%20b').bytes)).toBe('a b');
    expect(Array.from(fromDataUrl('data:application/octet-stream;base64,AQI=').bytes)).toEqual([1, 2]);
    expect(() => fromDataUrl('https://example.org/x.png')).toThrow();
  });

  it("keeps a failed PDF page's stand-in in a saved Word file", async () => {
    const page = failedPage(3, { w: 120, h: 160 }, 5);
    expect(page.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const files = unzipSync(await writeDocx(withPicture(page.src), deps));
    expect(strFromU8(files['word/document.xml'])).toContain('<w:drawing>');
    expect(Object.keys(files).some((k) => k.startsWith('word/media/'))).toBe(true);
  });

  it("keeps a failed PDF page's stand-in in a saved OpenDocument file", async () => {
    const page = failedPage(3, { w: 120, h: 160 }, 5);
    const files = unzipSync(await writeOdt(withPicture(page.src)));
    expect(strFromU8(files['content.xml'])).toContain('<draw:image');
    const svg = Object.keys(files).find((k) => k.startsWith('Pictures/') && k.endsWith('.svg'));
    expect(svg).toBeDefined();
    expect(strFromU8(files[svg!])).toContain('Page 3 could not be drawn');
  });

  it("keeps a failed PDF page's stand-in in a saved Rich Text file", async () => {
    const page = failedPage(3, { w: 120, h: 160 }, 5);
    const warn = vi.fn();
    const rtf = new TextDecoder().decode(await writeRtf(withPicture(page.src), { svgToPng: async () => PNG, warn }));
    expect(rtf).toContain('{\\pict');
    expect(rtf).toContain('\\pngblip');
    expect(warn).not.toHaveBeenCalledWith(RTF_PICTURE_NOTE);
  });

  it('reads an upper-case DATA: scheme and spaces around ;base64', () => {
    // URL schemes are case-insensitive (RFC 3986, section 3.1)
    expect(Array.from(fromDataUrl('DATA:application/octet-stream;base64,AQI=').bytes)).toEqual([1, 2]);
    expect(Array.from(fromDataUrl('data:application/octet-stream; base64,AQI=').bytes)).toEqual([1, 2]);
    expect(Array.from(fromDataUrl('data:application/octet-stream;charset=utf-8; base64 ,AQI=').bytes)).toEqual([1, 2]);
  });

  it('keeps an upper-case DATA: picture in a saved OpenDocument file', async () => {
    const files = unzipSync(await writeOdt(withPicture(`DATA:image/png;base64,${btoa(String.fromCharCode(...PNG))}`)));
    expect(Object.keys(files).some((k) => k.startsWith('Pictures/') && k.endsWith('.png'))).toBe(true);
  });

  it('says so when a picture that cannot be read is left out of an OpenDocument file', async () => {
    const warn = vi.fn();
    const files = unzipSync(await writeOdt(withPicture('data:image/png;base64,***'), { warn }));
    expect(Object.keys(files).some((k) => k.startsWith('Pictures/'))).toBe(false);
    expect(warn).toHaveBeenCalledWith(ODT_PICTURE_NOTE);
  });

  it('gives a player a decoded file for a base64 data URL with a parameter', () => {
    let made: Blob | null = null;
    const had = URL.createObjectURL, gone = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => { made = b; return 'blob:x'; });
    URL.revokeObjectURL = vi.fn();
    try {
      const got = playableUrl(`data:audio/wav;rate=8000;base64,${btoa('RIFF')}`);
      expect(got.url).toBe('blob:x');
      expect(made!.type).toBe('audio/wav');
      expect(made!.size).toBe(4); // the four bytes of 'RIFF', not its eight base64 characters
      got.done();
    } finally {
      URL.createObjectURL = had;
      URL.revokeObjectURL = gone;
    }
  });

  it('gives a player a decoded file for an upper-case DATA: URL with a space before base64', () => {
    let made: Blob | null = null;
    const had = URL.createObjectURL, gone = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => { made = b; return 'blob:y'; });
    URL.revokeObjectURL = vi.fn();
    try {
      const got = playableUrl(`DATA:audio/wav; base64,${btoa('RIFF')}`);
      expect(got.url).toBe('blob:y');
      expect(made!.size).toBe(4);
      got.done();
    } finally {
      URL.createObjectURL = had;
      URL.revokeObjectURL = gone;
    }
  });

  it('gives the type in lower case, so an upper-case IMAGE/PNG picture stays in a saved Word file', async () => {
    // media types are case-insensitive (RFC 2045, section 5.1)
    expect(fromDataUrl('data:IMAGE/PNG;base64,AQI=').mime).toBe('image/png');
    const files = unzipSync(await writeDocx(withPicture(`data:IMAGE/PNG;base64,${btoa(String.fromCharCode(...PNG))}`), deps));
    expect(strFromU8(files['word/document.xml'])).toContain('<w:drawing>');
    expect(Object.keys(files).some((k) => k.startsWith('word/media/') && k.endsWith('.png'))).toBe(true);
  });

  it('reads a sheet picture with a parameter, or an SVG not in base64, for a saved Excel file, but not raw bytes outside base64', () => {
    const png = dataUrlBytes(`data:image/png;charset=utf-8;base64,${btoa(String.fromCharCode(...PNG))}`);
    expect(png?.ext).toBe('png');
    expect(Array.from(png!.bytes)).toEqual(Array.from(PNG));
    const page = failedPage(3, { w: 120, h: 160 }, 5);
    const svg = dataUrlBytes(page.src);
    expect(svg?.ext).toBe('svg');
    expect(new TextDecoder().decode(svg!.bytes)).toContain('Page 3 could not be drawn');
    expect(dataUrlBytes('data:text/plain;charset=utf-8,abc')).toBeNull();
    // a GIF written without base64 holds raw bytes past 127, which reading as text would change
    expect(dataUrlBytes('data:image/gif,GIF89a\u0080\u00ff')).toBeNull();
    expect(dataUrlBytes(`data:image/gif;base64,${btoa('GIF89a')}`)?.ext).toBe('gif');
  });
});
