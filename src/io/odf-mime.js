// What an OpenDocument file says it is, from its first zip entry, without unpacking anything
// (so the sniffers that tell files apart need not load the zip library).
/** The characters of a media type as OpenDocument writes it (RFC 6838, 4.2, in lower case): where a guessed end stops. */
const MIME_CHAR = /^[a-z0-9.+\-/]$/;
/**
 * The packed size of the zip entry whose local header is at the start of the file, from the central directory
 * (APPNOTE.TXT 4.3.12 and 4.3.16), or null when the directory can't be found or doesn't list that entry.
 */
function centralSizeOfFirst(bytes) {
    const u16 = (at) => bytes[at] | (bytes[at + 1] << 8);
    const u32 = (at) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16)) + bytes[at + 3] * 0x1000000;
    // (the end of central directory record: PK\x05\x06, 22 bytes and a comment of at most 65,535 bytes at the end)
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
        if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0)
        return null;
    const count = u16(eocd + 10);
    let at = u32(eocd + 16);
    // budget: a 16-bit count, at most 65,535 steps, each over 46 bytes or more of the file and checked against its end
    for (let n = 0; n < count; n++) {
        if (at + 46 > bytes.length || bytes[at] !== 0x50 || bytes[at + 1] !== 0x4b || bytes[at + 2] !== 1 || bytes[at + 3] !== 2)
            return null;
        if (u32(at + 42) === 0) {
            const size = u32(at + 20);
            return size === 0xffffffff ? null : size;
        }
        at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
    }
    return null;
}
/**
 * The media type an OpenDocument file's first entry, `mimetype`, holds (ODF 1.3 Part 2, 3.3: the first entry, stored
 * uncompressed), or null when the first entry is not a stored `mimetype`. The entry's name and data are found from the
 * local file header's own name and extra field lengths (APPNOTE.TXT 4.3.7), not at a fixed place: a zip program may
 * write an extra field there. A zip program that streams its output writes the sizes after the data instead, with zero
 * in the header (APPNOTE.TXT 4.3.9, general purpose flag bit 3): the size is then taken from the central directory, or,
 * when that can't be read, the type is read up to the first character a media type doesn't have.
 */
export function odfMimetype(bytes) {
    // (a local file header: PK\x03\x04, the flags at 6, the method at 8, the packed size at 18, the name's length at 26, the extra field's at 28)
    if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4)
        return null;
    const u16 = (at) => bytes[at] | (bytes[at + 1] << 8);
    const flags = u16(6), method = u16(8), nameLen = u16(26), extraLen = u16(28);
    if (method !== 0 || nameLen !== 8)
        return null;
    if (String.fromCharCode(...bytes.subarray(30, 38)) !== 'mimetype')
        return null;
    const at = 30 + nameLen + extraLen;
    // (a media type is short: no more than 100 characters are read, whatever the size says)
    let size = (bytes[18] | (bytes[19] << 8) | (bytes[20] << 16)) + bytes[21] * 0x1000000;
    if (size === 0 || flags & 8)
        size = centralSizeOfFirst(bytes);
    if (size === null) {
        let end = at;
        while (end < Math.min(bytes.length, at + 100) && MIME_CHAR.test(String.fromCharCode(bytes[end])))
            end++;
        size = end - at;
    }
    const end = Math.min(bytes.length, at + Math.min(size, 100));
    if (end <= at)
        return null;
    return String.fromCharCode(...bytes.subarray(at, end));
}
