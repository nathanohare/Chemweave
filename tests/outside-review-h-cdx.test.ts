// @vitest-environment jsdom
//
// Outside review, batch H: CDX conversion. The bytes follow the public CDX format reference (CDX SDK,
// chemapps.stolaf.edu/iupac/cdx/sdk/: "CDX File Format", "Text" (style runs with UINT16 starting
// offsets), "Font Table" (each font's character set), "ObjectTag" (TagType and Value)); they are
// typed here, not taken from files made by ChemDraw.

import { describe, it, expect } from 'vitest';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

const hex = (s: string) => Uint8Array.from(s.replace(/\s+/g, '').match(/../g)!.map((h) => parseInt(h, 16)));
const HEADER = '56 6A 43 44 30 31 30 30 04 03 02 01' + ' 00'.repeat(11) + ' 80 00 00 00 00';
const xmlOf = (bytes: string) => cdxToCdxml(hex(HEADER + bytes + ' 00 00'));
const parses = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').getElementsByTagName('parsererror').length === 0;

describe('CDX conversion (#215)', () => {
  it('a property given twice is one attribute, so the CDXML still opens', () => {
    // bond id 29 from 21 to 22 with its Order (0x0600) given twice: double (2), then triple (4, the SDK's bond-order bits)
    const xml = xmlOf('05 80 1D 00 00 00 04 06 04 00 15 00 00 00 05 06 04 00 16 00 00 00 00 06 02 00 02 00 00 06 02 00 04 00 00 00');
    expect(parses(xml)).toBe(true);
    expect(xml).toContain('<b id="29" B="21" E="22" Order="3"/>');
  });
  it('an object tag\'s number is read whether its Value comes before or after its TagType', () => {
    // ObjectTag (0x8011) id 1: Value (0x0D05) 1.5 as an IEEE double, then TagType (0x0D00) Double (1)
    const xml = xmlOf('11 80 01 00 00 00 05 0D 08 00 00 00 00 00 00 00 F8 3F 00 0D 02 00 01 00 00 00');
    expect(xml).toMatch(/<objecttag [^>]*Value="1.5"/);
  });
  it('a single-byte text is read in its font\'s character set', () => {
    // font table (0x0100): Windows names, one font, id 3, character set 1251 (Cyrillic), named "Arial";
    // then a text (0x8006) id 2 whose one run uses font 3 and holds C4 E0, "Да" in Windows-1251
    // (Unicode code charts: U+0414 CYRILLIC CAPITAL LETTER DE, U+0430 CYRILLIC SMALL LETTER A)
    const fonts = '00 01 0F 00 00 00 01 00 03 00 E3 04 05 00 41 72 69 61 6C';
    const text = '06 80 02 00 00 00 00 07 0E 00 01 00 00 00 03 00 00 00 C8 00 03 00 C4 E0 00 00';
    expect(xmlOf(fonts + ' ' + text)).toContain('>Да</s>');
  });
  it('a text run starting past 65,535 characters isn\'t placed at a wrapped offset', () => {
    const long = 'a'.repeat(70000);
    const back = cdxToCdxml(cdxmlToCdx(`<CDXML><page id="1"><t id="2"><s font="3" size="10">${long}</s><s font="4" size="10">b</s></t></page></CDXML>`));
    const runs = [...new DOMParser().parseFromString(back, 'application/xml').getElementsByTagName('s')].map((s) => s.textContent ?? '');
    expect(runs.join('')).toBe(long + 'b');
    // the first run keeps all its characters (a wrapped offset would cut it at 70,000 - 65,536)
    expect(runs[0].length).toBeGreaterThanOrEqual(70000);
  });
});
