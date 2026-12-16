// @vitest-environment jsdom
//
// SVG pictures that declare XML entities: an Illustrator-style file (its namespaces declared as
// entities, as Adobe Illustrator writes them) still reads, while one whose entities nest into a huge
// text is refused before any XML parser sees it. The SVGs are written here by hand.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderEdited } from '../src/ui/si-crop';
import { NO_CROP, editSvg, svgSize, type PictureEdit } from '../src/si/picture-edit';
import { withSvgEntities, withoutDoctype, parseSvgText, checkedSvgText } from '../src/io/xml';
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

describe('SVG DOCTYPEs cut out: what is left, and what is written in', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">';

  it('text either side of a DOCTYPE cut out that would join into another one is refused', () => {
    const spliced = '<!DOC<!DOCTYPE x>TYPE svg [<!ENT<!DOCTYPE x>ITY a0 "lol">]>' + SVG + '<text>&a0;</text></svg>';
    expect(() => withoutDoctype(spliced)).toThrow(/entities/);
    expect(() => withSvgEntities(spliced)).toThrow();
    expect(checkedSvgText(spliced)).toBeNull();
    // (a "<" just before a DOCTYPE cut out)
    expect(() => withoutDoctype('<<!DOCTYPE x>!DOCTYPE svg [<!ENTITY a "b">]><svg/>')).toThrow(/entities/);
    // a file's own DOCTYPE is still cut out as before
    expect(withoutDoctype('<?xml version="1.0"?><!DOCTYPE svg><svg/>')).toBe('<?xml version="1.0"?><svg/>');
  });

  it('a comment in the DOCTYPE holding a quote or a "]" is stepped over', () => {
    const quote = `<!DOCTYPE svg [<!-- Adobe's namespaces --><!ENTITY ns "http://www.w3.org/2000/svg">]><svg xmlns="&ns;"/>`;
    expect(withSvgEntities(quote)).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const bracket = '<!DOCTYPE svg [<!-- [1] --><!ENTITY ns "http://www.w3.org/2000/svg">]><svg xmlns="&ns;"/>';
    expect(withSvgEntities(bracket)).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
  });

  it('an attribute list whose default has a % in it is cut out, not refused', () => {
    expect(withSvgEntities('<!DOCTYPE svg [<!ATTLIST svg width CDATA "50%">]><svg/>')).toBe('<svg/>');
    // (a parameter entity outside a quoted part is still refused)
    expect(() => withSvgEntities('<!DOCTYPE svg [<!ATTLIST svg %p; CDATA "50%">]><svg/>')).toThrow();
  });

  it('an entity is written in only where the parser would read it, not in a comment, CDATA or instruction', () => {
    const t = '<!DOCTYPE svg [<!ENTITY e "]]>"><!ENTITY v "a--b"><!ENTITY lab "Pd">]>' + SVG +
      '<text><![CDATA[&lab;]]></text><!-- &v; --><?pi &e;?><text>&lab;</text></svg>';
    const got = withSvgEntities(t);
    expect(got).toContain('<![CDATA[&lab;]]>');
    expect(got).toContain('<!-- &v; -->');
    expect(got).toContain('<?pi &e;?>');
    expect(got).toContain('<text>Pd</text>');
    // (a predefined name keeps its own meaning)
    expect(withSvgEntities('<!DOCTYPE svg [<!ENTITY lt "x">]><svg><text>&lt;</text></svg>')).toBe('<svg><text>&lt;</text></svg>');
    // (an entity used only in a comment adds nothing toward the 1 MB limit)
    const big = 'x'.repeat(1000);
    expect(() => withSvgEntities(`<!DOCTYPE svg [<!ENTITY k "${big}">]><svg><!-- ${'&k;'.repeat(1100)} --></svg>`)).not.toThrow();
  });

  it('a picture with many unclosed DOCTYPEs is read at once, not frozen on', () => {
    // (20,000 of them in about 200 KB, after the root, with no ">" after them: the old pattern went
    // over the rest of the text from each, some 5 s here and 30 s for 500 KB)
    const text = SVG + '</svg>' + '<!DOCTYPE '.repeat(20_000);
    const t0 = performance.now();
    expect(svgSize(text)).toBeNull();
    expect(editSvg(text, edit)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
    // (and a picture with its own DOCTYPE, a comment and CDATA before the root is still read)
    expect(svgSize('<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "b">]><!-- <svg width="1"> -->' + SVG + '</svg>')).toEqual({ w: 10, h: 10 });
  });
});
