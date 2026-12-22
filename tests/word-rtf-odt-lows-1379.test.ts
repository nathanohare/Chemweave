// @vitest-environment jsdom
//
// Word, RTF and OpenDocument lows (batch 1379). Every file here is built in the test itself, as the formats' own
// documents have them (ECMA-376 Part 1; RTF 1.9.1; OpenDocument 1.3 Part 3), not made by any other program.
import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { defaultHeaderFooter, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText, type HeaderFooter } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const deps: DocxDeps = { async picture() { return null; } };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
/** The accents of Office's 2013 to 2022 theme (accent1 4472C4, accent2 ED7D31), and a dark and a gray one. */
const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:clrScheme name="C">` +
  Object.entries({ dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' })
    .map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('') + '</a:clrScheme></a:themeElements></a:theme>';

/** A Word file with this body, a header (when given) and the theme above. */
function wordFile(body: string, header = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId8" Type="${REL}theme" Target="theme/theme1.xml"/>${header ? `<Relationship Id="rId9" Type="${REL}header" Target="header1.xml"/>` : ''}</Relationships>`),
    'word/theme/theme1.xml': strToU8(THEME),
    ...(header ? { 'word/header1.xml': strToU8(`${HEAD}<w:hdr ${W}>${header}</w:hdr>`) } : {}),
    'word/document.xml': strToU8(`${HEAD}<w:document ${W}><w:body>${body}<w:sectPr>${header ? '<w:headerReference w:type="default" r:id="rId9"/>' : ''}</w:sectPr></w:body></w:document>`),
  });
}
const N = () => runStyleOf(newDocument().styles.Normal);
/** A document of plain paragraphs, with the paragraph settings and objects given. */
function docOf(runs: TextRun[], paras: Partial<ParaStyle>[] = [], objects: Record<number, DocObject> = {}): DocText {
  const d = newDocument();
  const n = rt.plainText(runs).split('\n').length;
  return { ...d, runs, paras: Array.from({ length: n }, (_, i) => paraFromStyle(d.styles.Normal, paras[i] ?? {})), objects };
}
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const part = (b: Uint8Array, name: string) => strFromU8(unzipSync(b)[name]);
const cellFill = async (shd: string): Promise<string | undefined> => {
  const { doc } = await readDocx(wordFile(`<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${shd}</w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>`));
  const o = Object.values(doc.objects).find((x) => x.kind === 'table');
  return o?.kind === 'table' ? o.table.rows[0][0].fill : undefined;
};

describe('Word theme fills with a tint or a shade and no color of their own', () => {
  // The colors Word shows beside these attributes in its own built-in styles with this theme (Grid Table and List Table, Accent 1
  // and 2: w:fill D9E2F3 with themeFillTint 33, B4C6E7 with 66, 8EAADB with 99; Heading 1: 2F5496 with themeShade BF).
  it.each([
    ['accent1', 'Tint', '33', 'D9E2F3'], ['accent1', 'Tint', '66', 'B4C6E7'], ['accent1', 'Tint', '99', '8EAADB'], ['accent1', 'Shade', 'BF', '2F5496'],
    ['accent2', 'Tint', '33', 'FBE4D5'], ['accent2', 'Tint', '66', 'F7CAAC'], ['accent2', 'Tint', '99', 'F4B083'], ['accent2', 'Shade', 'BF', 'C45911'],
    ['background1', 'Shade', 'D9', 'D9D9D9'], ['background1', 'Shade', 'F2', 'F2F2F2'],
  ])('shows %s with %s %s as Word does', async (color, kind, value, want) => {
    const got = (await cellFill(`<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="${color}" w:themeFill${kind}="${value}"/>`)) ?? '';
    const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16));
    rgb(got).forEach((v, i) => expect(Math.abs(v - rgb(want)[i]), `${got} for ${want}`).toBeLessThanOrEqual(1));
  });
  it('keeps the color Word wrote, and a theme color with neither', async () => {
    expect(await cellFill('<w:shd w:val="clear" w:color="auto" w:fill="123456" w:themeFill="accent1" w:themeFillTint="33"/>')).toBe('#123456');
    expect(await cellFill('<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1"/>')).toBe('#4472c4');
  });
});

describe('Word shading patterns', () => {
  it('mixes the pattern\'s color into the fill by its share', async () => {
    // (halfway from white to black; a quarter of the way from yellow to red; 12.5% black on white; all of it)
    expect(await cellFill('<w:shd w:val="pct50" w:color="000000" w:fill="FFFFFF"/>')).toBe('#808080');
    expect(await cellFill('<w:shd w:val="pct25" w:color="FF0000" w:fill="FFFF00"/>')).toBe('#ffbf00');
    expect(await cellFill('<w:shd w:val="pct12" w:color="auto" w:fill="auto"/>')).toBe('#dfdfdf');
    expect(await cellFill('<w:shd w:val="solid" w:color="00FF00" w:fill="FFFFFF"/>')).toBe('#00ff00');
  });
  it('takes the pattern\'s color from the theme too', async () => {
    expect(await cellFill('<w:shd w:val="solid" w:color="auto" w:themeColor="accent2" w:fill="auto"/>')).toBe('#ed7d31');
  });
  it('leaves clear shading, stripes and none as they were', async () => {
    expect(await cellFill('<w:shd w:val="clear" w:color="FF0000" w:fill="FFFF00"/>')).toBe('#ffff00');
    expect(await cellFill('<w:shd w:val="horzStripe" w:color="FF0000" w:fill="FFFF00"/>')).toBe('#ffff00');
    expect(await cellFill('<w:shd w:val="clear" w:color="auto" w:fill="auto"/>')).toBeUndefined();
  });
  it('shades paragraphs so, and text, whose shading is written back as it was', async () => {
    const { doc } = await readDocx(wordFile('<w:p><w:pPr><w:shd w:val="pct50" w:color="000000" w:fill="FFFFFF"/></w:pPr><w:r><w:rPr><w:shd w:val="pct25" w:color="FF0000" w:fill="FFFF00"/></w:rPr><w:t>shaded</w:t></w:r></w:p>'));
    expect(doc.paras[0].shade).toBe('#808080');
    expect(doc.runs[0].highlight).toBe('#ffbf00');
    expect(part(await writeDocx(doc, deps), 'word/document.xml')).toContain('<w:shd w:val="pct25" w:color="FF0000" w:fill="FFFF00"/>');
  });
});

describe('Word headers with tracked formatting', () => {
  const by = 'w:id="7" w:author="Researcher" w:date="2026-01-05T10:00:00Z"';
  it('keeps tracked formatting of text, and saves it', async () => {
    const { doc } = await readDocx(wordFile('<w:p><w:r><w:t>Body</w:t></w:r></w:p>', `<w:p><w:r><w:rPr><w:rPrChange ${by}><w:rPr><w:b/></w:rPr></w:rPrChange></w:rPr><w:t>Example Lab</w:t></w:r></w:p>`));
    expect(rt.plainText(doc.hf.bodies?.header?.runs ?? [])).toBe('Example Lab');
    const files = unzipSync(await writeDocx(doc, deps));
    expect(Object.keys(files).filter((n) => /^word\/header/.test(n)).map((n) => strFromU8(files[n])).join('')).toContain('<w:rPrChange ');
  });
  it('still reads one with no change as the three places', async () => {
    const { doc } = await readDocx(wordFile('<w:p/>', '<w:p><w:r><w:t>Example Lab</w:t></w:r></w:p>'));
    expect(doc.hf.bodies?.header).toBeUndefined();
    expect(doc.hf.header[0]).toBe('Example Lab');
  });
});

describe('Word: the bookmark round a caption number that a cross-reference points at', () => {
  /** "Figure 1" and a reference to it, with a form field of the name the caption's bookmark would get. */
  const doc = (): DocText => {
    const n = N();
    return docOf([{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '\nSee ' }, objectRun(2, n), { ...n, text: ' ' }, objectRun(3, n)], [{ style: 'Caption' }], {
      1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'form', type: 'text', name: '_Ref100000001', value: 'x' },
    } as Record<number, DocObject>);
  };
  const names = (xml: string) => Array.from(xml.matchAll(/<w:bookmarkStart [^>]*w:name="(_Ref[^"]*)"/g), (m) => m[1]);
  it('has a name no form field has', async () => {
    const got = names(part(await writeDocx(doc(), deps), 'word/document.xml'));
    expect(got).toHaveLength(2);
    expect(new Set(got).size).toBe(2);
  });
  it('has a name no paragraph in a header has', async () => {
    const d = doc();
    delete d.objects[3];
    const t: DocText = { ...d, runs: d.runs.slice(0, -1), hf: { ...d.hf, bodies: { header: { runs: [{ ...N(), text: 'Lab' }], paras: [{ marks: ['_Ref100000001'] }] } } } };
    expect(names(part(await writeDocx(t, deps), 'word/document.xml'))).toEqual(['_Ref1100000001']);
  });
});

describe('RTF: sections where only some have Different Odd & Even Pages', () => {
  const facing = (header: string, even: string): HeaderFooter => ({ ...defaultHeaderFooter(), numbers: 'none', header: [header, '', ''], oddEven: true, even: { header: [even, '', ''], footer: ['', '', ''] } });
  const plain = (header: string): HeaderFooter => ({ ...defaultHeaderFooter(), header: [header, '', ''], numbers: 'footer-right' });
  const two = (a: HeaderFooter, b: HeaderFooter): DocText => ({ ...docOf([{ ...N(), text: 'One\nTwo' }], [{}, { section: { kind: 'nextPage', hf: b } }]), hf: a });
  it('gives a later section without it its own header on even pages, not the one before\'s', async () => {
    const out = await writeRtf(two(facing('Odd', 'Even'), plain('Back matter')));
    const text = Array.from(out, (c) => String.fromCharCode(c)).join('');
    const second = text.slice(text.indexOf('\\sect\\sectd') + 1);
    expect(second).toMatch(/\{\\headerl [^{}]*(\{[^{}]*)*Back matter/);
    const secs = sectionsOf(readRtf(out).doc);
    expect(secs[0].hf).toMatchObject({ header: ['Odd', '', ''], oddEven: true, even: { header: ['Even', '', ''] } });
    expect(secs[1].hf.header).toEqual(['Back matter', '', '']);
    expect(secs[1].hf.numbers).toBe('footer-right');
    expect(secs[1].hf.oddEven).toBeFalsy();
  });
  it('and a formatted one', async () => {
    const own: HeaderFooter = { ...plain(''), bodies: { header: { runs: [{ ...N(), bold: true, text: 'Back matter' }], paras: [{ align: 'center' }] } } };
    const secs = sectionsOf(readRtf(await writeRtf(two(facing('Odd', 'Even'), own))).doc);
    expect(rt.plainText(secs[1].hf.bodies?.header?.runs ?? [])).toBe('Back matter');
    expect(secs[1].hf.bodies?.evenHeader).toBeUndefined();
    expect(secs[1].hf.oddEven).toBeFalsy();
  });
  it('keeps a later section\'s own blank even header', async () => {
    const secs = sectionsOf(readRtf(await writeRtf(two(facing('Odd', 'Even'), facing('Odd two', '')))).doc);
    expect(secs[1].hf).toMatchObject({ header: ['Odd two', '', ''], oddEven: true, even: { header: ['', '', ''] } });
  });
});

describe('RTF: a page number in hidden text of a header', () => {
  // (\v is hidden text: RTF 1.9.1, Character Formatting Properties)
  it.each([
    ['the whole field', '{\\v {\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}}'], ['its result', '{\\field{\\*\\fldinst PAGE}{\\fldrslt {\\v 1}}}'],
    ['a field with no result', '{\\v{\\field{\\*\\fldinst PAGE}{\\fldrslt }}}'], ['the old kind', '{\\v\\chpgn}'],
  ])('is not shown: %s', (_what, field) => {
    const { doc } = readRtf(rtfBytes(`{\\rtf1{\\header Example Lab ${field}\\par}Body\\par}`));
    expect(doc.hf.header[0]).toBe('Example Lab');
    expect(doc.hf.numbers).toBe('none');
  });
  it('is shown where it is not hidden', () => {
    for (const f of ['{\\field{\\*\\fldinst PAGE}{\\fldrslt 1}}', '{\\field{\\*\\fldinst PAGE}{\\fldrslt }}', '{\\v x}\\chpgn']) {
      expect(readRtf(rtfBytes(`{\\rtf1{\\header Example Lab ${f}\\par}Body\\par}`)).doc.hf.numbers, f).toBe('header-left');
    }
  });
});

describe('RTF: a table inside something a header leaves out', () => {
  it('does not make the header\'s own text a table', () => {
    for (const word of ['object', 'nonshppict', 'atnid']) {
      const { doc } = readRtf(rtfBytes(`{\\rtf1{\\header\\pard\\intbl Example Lab{\\${word} {\\trowd\\cellx1000\\intbl x\\cell\\row}}\\par}Body\\par}`));
      expect(Object.values(doc.objects).some((o) => o?.kind === 'table'), word).toBe(false);
      expect(doc.hf.header[0], word).toBe('Example Lab');
    }
  });
  it('still finds the header\'s own row after it', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1{\\header\\pard\\intbl Example Lab{\\object x}\\cell\\trowd\\cellx3000\\row\\pard\\par}Body\\par}'));
    expect(Object.values(doc.objects).some((o) => o?.kind === 'table')).toBe(true);
  });
});

describe('RTF: a text box or note that stands in a link', () => {
  it('keeps the link on the box, not on the text in it', async () => {
    const n = N(), link = 'https://example.com/';
    const t = docOf([{ ...n, text: 'See ' }, { ...objectRun(1, n), link }, { ...n, text: ' here' }], [], {
      1: { kind: 'textbox', runs: [{ ...n, text: 'In the box' }], w: 100, float: { wrap: 'square', x: 0, y: 0 } },
    });
    const { doc } = readRtf(await writeRtf(t));
    const at = doc.runs.find((r) => r.obj !== undefined)!, o = doc.objects[at.obj!];
    expect(at.link).toBe(link);
    expect(o.kind === 'textbox' && o.runs.map((r) => [r.text, r.link])).toEqual([['In the box', undefined]]);
  });
  it('still reads a link in the note\'s own text', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1{\\field{\\*\\fldinst HYPERLINK "https://a.example/"}{\\fldrslt A{\\footnote \\chftn {\\field{\\*\\fldinst HYPERLINK "https://b.example/"}{\\fldrslt B}} C}}}\\par}'));
    const o = Object.values(doc.objects).find((x) => x?.kind === 'note');
    expect(o?.kind === 'note' && o.runs.map((r) => [r.text.trim(), r.link])).toEqual([['B', 'https://b.example/'], ['C', undefined]]);
    expect(doc.runs[0]).toMatchObject({ text: 'A', link: 'https://a.example/' });
  });
});

describe('OpenDocument', () => {
  const NSS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
  const odt = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`${HEAD}<office:document-content ${NSS} office:version="1.3"><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);
  const frame = '<draw:frame text:anchor-type="page" text:anchor-page-number="1" svg:width="72pt" svg:height="36pt"><draw:text-box><text:p>In the box</text:p></draw:text-box></draw:frame>';
  it('opens a linked text box anchored to the page, with its link', () => {
    for (const body of [`<draw:a xlink:href="https://example.com/">${frame}</draw:a><text:p>Text</text:p>`, `<text:p>Text</text:p><draw:a xlink:href="https://example.com/">${frame}</draw:a>`]) {
      const { doc } = readOdt(odt(body));
      const at = doc.runs.find((r) => r.obj !== undefined);
      expect(at?.link).toBe('https://example.com/');
      expect(doc.objects[at!.obj!].kind).toBe('textbox');
      expect(doc.runs.filter((r) => r.text.includes('Text')).every((r) => !r.link)).toBe(true);
    }
  });

  it('keeps a header\'s line breaks inside its paragraph', async () => {
    const d = docOf([{ ...N(), text: 'Body' }]);
    const t: DocText = { ...d, hf: { ...defaultHeaderFooter(), bodies: { header: { runs: [{ ...N(), bold: true, text: 'Example Lab\nDepartment\nNew paragraph' }], paras: [{ align: 'center' }, { align: 'center', soft: true }, {}] } } } };
    const out = await writeOdt(t);
    const header = /<style:header>[\s\S]*?<\/style:header>/.exec(part(out, 'styles.xml'))?.[0] ?? '';
    expect(header.match(/<text:p /g)).toHaveLength(2);
    expect(header.match(/<text:line-break\/>/g)).toHaveLength(1);
    const back = readOdt(out).doc.hf.bodies?.header;
    expect(rt.plainText(back?.runs ?? [])).toBe('Example Lab\nDepartment\nNew paragraph');
    expect(back?.paras?.map((p) => !!p.soft)).toEqual([false, true, false]);
  });

  /** The list style each list is in, outermost first, and a list style's levels, from a saved file. */
  const lists = async (paras: Partial<ParaStyle>[]) => {
    const out = await writeOdt(docOf([{ ...N(), text: paras.map((_, i) => `p${i}`).join('\n') }], paras));
    const styles = part(out, 'styles.xml');
    const used = Array.from(part(out, 'content.xml').matchAll(/<text:list text:style-name="([^"]+)"/g), (m) => m[1]);
    const levels = (name: string) => Array.from((styles.split(`<text:list-style style:name="${name}">`)[1] ?? '').split('</text:list-style>')[0].matchAll(/<text:list-level-style-\w+ ([^>]*)>/g), (m) => m[1]);
    return { used, levels, out };
  };
  it('writes the bullets shown here for each level', async () => {
    const { used, levels } = await lists([{ list: 'bullet' }, { list: 'bullet', level: 1 }]);
    expect(used).toEqual(['Bullets', 'Bullets']);
    expect(levels('Bullets').map((l) => /bullet-char="([^"]*)"/.exec(l)?.[1])).toEqual(['•', '–', '•', '–', '»', '•', '–', '•', '–']);
  });
  it('writes a bullet picked from the library, and a numbering scheme', async () => {
    const { used, levels, out } = await lists([{ list: 'bullet', bullet: '✓' }, { list: 'bullet', bullet: '✓' }, { list: 'bullet' }, {}, { list: 'number', scheme: 'brackets' }, { list: 'number', scheme: 'brackets', level: 1 }, {}, { list: 'number', scheme: 'legal' }, { list: 'number', scheme: 'legal', level: 1 }, {}, { list: 'number' }, {}, { list: 'number', numType: 'romanUcParenR' }]);
    expect(used).toHaveLength(8);
    const [check, plain, brackets, brackets2, legal, legal2, usual, roman] = used;
    expect([plain, usual]).toEqual(['Bullets', 'Numbering']);
    expect([brackets2, legal2]).toEqual([brackets, legal]);
    expect(levels(check)[0]).toContain('text:bullet-char="✓"');
    expect(levels(brackets)[0]).toBe('text:level="1" style:num-prefix="(" style:num-suffix=")" style:num-format="1"');
    expect(levels(brackets)[1]).toBe('text:level="2" style:num-prefix="(" style:num-suffix=")" style:num-format="a" style:num-letter-sync="true"');
    expect(levels(legal)[1]).toBe('text:level="2" style:num-format="1" text:display-levels="2"');
    expect(levels(usual)[1]).toBe('text:level="2" style:num-suffix="." style:num-format="a" style:num-letter-sync="true"');
    expect(levels(roman)[0]).toBe('text:level="1" style:num-suffix=")" style:num-format="I"');
    expect(readOdt(out).doc.paras.map((p) => p.list)).toEqual(['bullet', 'bullet', 'bullet', undefined, 'number', 'number', undefined, 'number', 'number', undefined, 'number', undefined, 'number']);
  });
});
