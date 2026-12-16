// @vitest-environment jsdom
//
// SVG pictures that declare XML entities: an Illustrator-style file (its namespaces declared as
// entities, as Adobe Illustrator writes them) still reads, while one whose entities nest into a huge
// text is refused before any XML parser sees it. The SVGs are written here by hand.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderEdited } from '../src/ui/si-crop';
import { NO_CROP, type PictureEdit } from '../src/si/picture-edit';
import { withSvgEntities, parseSvgText, checkedSvgText } from '../src/io/xml';
import { drawingInSvg } from '../src/io/ole-kept';

const ILLUSTRATOR = '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n' +
  '\t<!ENTITY ns_extend "http://ns.adobe.com/Extensibility/1.0/">\n\t<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n\t<!-- a note -->\n]>\n' +
  '<svg version="1.1" xmlns="&ns_svg;" xmlns:x="&ns_extend;" width="100px" height="50px" viewBox="0 0 100 50"><rect width="40" height="20"/></svg>';
// ten entities, each ten of the one before: 10¹⁰ characters when expanded
const LAUGHS = '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a0 "lol">' +
  Array.from({ length: 10 }, (_, i) => `<!ENTITY a${i + 1} "${`&a${i};`.repeat(10)}">`).join('') +
  ']><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text>&a10;</text></svg>';
const edit: PictureEdit = { original: 'x.svg', rotate: 0, flip: false, crop: { ...NO_CROP, l: 0.1 } };
const enc = (s: string) => new TextEncoder().encode(s);

describe('an SVG picture cropped for the SI', () => {
  const seen: string[] = [];
  afterEach(() => { vi.restoreAllMocks(); seen.length = 0; });
  const watch = () => {
    const parse = DOMParser.prototype.parseFromString;
    vi.spyOn(DOMParser.prototype, 'parseFromString').mockImplementation(function (this: DOMParser, s: string, t: DOMParserSupportedType) { seen.push(s); return parse.call(this, s, t); });
  };

  it('one whose entities nest into a huge text is refused before an XML parser reads it', async () => {
    watch();
    expect(await renderEdited('x.svg', enc(LAUGHS), edit)).toBeNull();
    expect(seen.some((s) => s.includes('<!ENTITY'))).toBe(false);
  });

  it('an Illustrator-style one, its namespaces declared as entities, is still cropped', async () => {
    watch();
    const got = await renderEdited('x.svg', enc(ILLUSTRATOR), edit);
    expect(got?.svg).toBe(true);
    expect(seen.some((s) => s.includes('<!ENTITY'))).toBe(false);
  });
});

describe('SVG entities written in', () => {
  it('only plain ones declared in the file, adding at most 1 MB', () => {
    const doc = parseSvgText(ILLUSTRATOR);
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.documentElement.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(doc.documentElement.getAttribute('xmlns:x')).toBe('http://ns.adobe.com/Extensibility/1.0/');
    expect(() => withSvgEntities(LAUGHS)).toThrow();
    // a plain entity used too often
    const big = `<!DOCTYPE svg [<!ENTITY k "${'k'.repeat(1000)}">]><svg xmlns="http://www.w3.org/2000/svg"><text>${'&k;'.repeat(1100)}</text></svg>`;
    expect(() => withSvgEntities(big)).toThrow();
    // parameter and external entities, and other declarations
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ENTITY % p "x">]><svg/>')).toThrow();
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ENTITY e SYSTEM "file:///etc/passwd">]><svg>&e;</svg>')).toThrow();
    // (an attribute list adds no text: it is cut out with the DOCTYPE, not refused; see below)
    // quotes in an entity's text go into an attribute safely
    expect(parseSvgText(`<!DOCTYPE svg [<!ENTITY q 'say "hi"'>]><svg xmlns="http://www.w3.org/2000/svg" id="&q;"/>`).documentElement.id).toBe('say "hi"');
    // no DOCTYPE: the text as it is
    expect(withSvgEntities('<svg>&amp;</svg>')).toBe('<svg>&amp;</svg>');
  });

  it('a kept SVG with a nested-entity DOCTYPE is read as holding no drawing, at once', () => {
    const t0 = performance.now();
    expect(drawingInSvg(enc(LAUGHS))).toBeNull();
    expect(drawingInSvg(enc(ILLUSTRATOR))).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('SVG declarations that add no text, and character references in entities', () => {
  // (XML 1.0: element, attribute-list and notation declarations, §3.2, §3.3, §4.7; character references, §4.1)
  const ATTLIST = '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n' +
    '\t<!ATTLIST svg xmlns:xlink CDATA #FIXED "http://www.w3.org/1999/xlink">\n\t<!ELEMENT note (#PCDATA)>\n\t<!NOTATION png SYSTEM "image/png">\n]>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="50" viewBox="0 0 100 50"><rect width="40" height="20"/></svg>';

  it('an SVG whose DOCTYPE lists attributes, elements or notations is still cropped', async () => {
    const got = await renderEdited('x.svg', enc(ATTLIST), edit);
    expect(got?.svg).toBe(true);
    // (a > inside a quoted default value is text, not the end of the declaration)
    expect(parseSvgText('<!DOCTYPE svg [<!ATTLIST svg data-x CDATA "a>b">]><svg xmlns="http://www.w3.org/2000/svg"/>').getElementsByTagName('parsererror')).toHaveLength(0);
  });

  it('an entity holding a character reference is written in, and reads as that character', () => {
    for (const ref of ['&#169;', '&#xA9;']) {
      const doc = parseSvgText(`<!DOCTYPE svg [<!ENTITY copy "${ref} Example Lab">]><svg xmlns="http://www.w3.org/2000/svg"><text>&copy;</text></svg>`);
      expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
      expect(doc.documentElement.textContent).toBe('\u00a9 Example Lab');
    }
  });

  it('every hostile declaration is still refused', () => {
    // a parameter entity used in an attribute list, or one declared beside it
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ENTITY % p "x"><!ATTLIST svg %p; CDATA "y">]><svg/>')).toThrow();
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ATTLIST svg %p;>]><svg/>')).toThrow();
    // an unclosed declaration
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ATTLIST svg a CDATA "x"]><svg/>')).toThrow();
    // a named reference beside a character reference still nests: refused
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ENTITY a "x"><!ENTITY b "&#169;&a;">]><svg>&b;</svg>')).toThrow();
    // (a character reference can't name an entity, so it can't swell: the bomb is still refused)
    expect(() => withSvgEntities(LAUGHS)).toThrow();
  });
});

describe('the SVG text kept is the text checked', () => {
  it('a cropped SVG is saved with its plain entities written in and no DOCTYPE', async () => {
    const got = await renderEdited('x.svg', enc(ILLUSTRATOR), edit);
    const text = new TextDecoder().decode(got!.bytes);
    expect(text).not.toContain('<!DOCTYPE');
    expect(text).not.toContain('&ns_');
    expect(text).toContain('xmlns:x="http://ns.adobe.com/Extensibility/1.0/"');
    expect(checkedSvgText(LAUGHS)).toBeNull();
  });
});
