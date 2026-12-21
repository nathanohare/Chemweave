// What an OpenDocument file says it is, from its first zip entry, without unpacking anything
// (so the sniffers that tell files apart need not load the zip library).

/**
 * The media type an OpenDocument file's first entry, `mimetype`, holds (ODF 1.3 Part 2, 3.3: the first entry, stored
 * uncompressed), or null when the first entry is not a stored `mimetype`. The entry's name and data are found from the
 * local file header's own name and extra field lengths (APPNOTE.TXT 4.3.7), not at a fixed place: a zip program may
 * write an extra field there.
 */
export function odfMimetype(bytes: Uint8Array): string | null {
  // (a local file header: PK\x03\x04, the method at 8, the packed size at 18, the name's length at 26, the extra field's at 28)
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) return null;
  const u16 = (at: number) => bytes[at] | (bytes[at + 1] << 8);
  const method = u16(8), nameLen = u16(26), extraLen = u16(28);
  if (method !== 0 || nameLen !== 8) return null;
  if (String.fromCharCode(...bytes.subarray(30, 38)) !== 'mimetype') return null;
  const at = 30 + nameLen + extraLen;
  // (a media type is short: no more than 100 characters are read, whatever the size says)
  const size = (bytes[18] | (bytes[19] << 8) | (bytes[20] << 16)) + bytes[21] * 0x1000000;
  const end = Math.min(bytes.length, at + Math.min(size, 100));
  if (end <= at) return null;
  return String.fromCharCode(...bytes.subarray(at, end));
}
