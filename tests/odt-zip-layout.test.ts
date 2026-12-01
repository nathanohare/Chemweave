// OpenDocument packaging: the first zip entry must be the stored, uncompressed "mimetype" file whose
// sizes are in its local header (no data descriptor), so a reader finds the media type at byte 38.
// Source: OASIS ODF 1.3 Part 2 (Packages), §3.3 "MIME Media Type"; PKWARE APPNOTE 6.3.x §4.3.7 and
// §4.4.4 (general purpose bit 3 = sizes in a data descriptor). LibreOffice refuses a package
// whose mimetype entry sets bit 3.
import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeOdt } from '../src/io/odt';
import { newDocument, runStyleOf } from '../src/document/document';

const MIME = 'application/vnd.oasis.opendocument.text';

describe('OpenDocument text zip layout', () => {
  it('writes the mimetype first, stored, with its sizes in the local header', async () => {
    const d = newDocument();
    d.runs = [{ ...runStyleOf(d.styles.Normal), text: 'Aspirin' }];
    const bytes = await writeOdt(d);
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(6, true) & 8).toBe(0); // no data descriptor
    expect(v.getUint16(8, true)).toBe(0); // stored
    expect(v.getUint32(18, true)).toBe(MIME.length);
    expect(v.getUint32(22, true)).toBe(MIME.length);
    expect(v.getUint16(28, true)).toBe(0); // no extra field
    expect(strFromU8(bytes.slice(30, 38))).toBe('mimetype');
    expect(strFromU8(bytes.slice(38, 38 + MIME.length))).toBe(MIME);
    const files = unzipSync(bytes);
    expect(Object.keys(files)[0]).toBe('mimetype');
    expect(strFromU8(files['content.xml'])).toContain('Aspirin');
  });
});
