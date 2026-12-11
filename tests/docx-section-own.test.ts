// @vitest-environment jsdom
//
// What each Word section has for itself, not taken from the section before: Different First Page
// (w:titlePg, F-W-013) and the page border (w:pgBorders, F-W-014). A later section linked to the
// one before's header and footer was saved with the first section's titlePg, so its first page
// lost its header in Word; a page border on a later section was dropped, and the first
// section's was written on every section.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { DocLayouter } from '../src/document/doc-layout';
import { sectionsOf, linkedHf, hasTitlePg, changeSection, newBreak } from '../src/document/sections';
import { defaultHeaderFooter } from '../src/document/document';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

// ECMA-376 Part 1, §17.10.6 titlePg and §17.6.10 pgBorders are properties of each section's own
// sectPr; §17.10.5 headerReference: a section without its own takes the section before's
const PG = '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
const BORDER = '<w:pgBorders w:offsetFrom="page"><w:top w:val="double" w:sz="24" w:space="24" w:color="1B7F79"/><w:left w:val="double" w:sz="24" w:space="24" w:color="1B7F79"/><w:bottom w:val="double" w:sz="24" w:space="24" w:color="1B7F79"/><w:right w:val="double" w:sz="24" w:space="24" w:color="1B7F79"/></w:pgBorders>';
const p = (t: string, sect = '') => `<w:p>${sect ? `<w:pPr><w:sectPr>${sect}</w:sectPr></w:pPr>` : ''}<w:r><w:t>${t}</w:t></w:r></w:p>`;
const hdr = (t: string) => `<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:hdr>`;

function wordFile(): Uint8Array {
  const body = p('one', `<w:headerReference w:type="default" r:id="rH1"/><w:headerReference w:type="first" r:id="rH2"/>${PG}<w:titlePg/>`) +
    p('two', PG) +
    p('three') + `<w:sectPr>${PG}${BORDER}</w:sectPr>`;
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rH1" Type="${R}header" Target="header1.xml"/><Relationship Id="rH2" Type="${R}header" Target="header2.xml"/></Relationships>`),
    'word/header1.xml': strToU8(hdr('Running head')),
    'word/header2.xml': strToU8(hdr('Title page head')),
  });
}

const sectPrs = (xml: string) => [...xml.matchAll(/<w:sectPr>(.*?)<\/w:sectPr>/g)].map((m) => m[1]);

describe('what each section has for itself (F-W-013, F-W-014)', () => {
  it('reads a later section\'s own Different First Page and page border', async () => {
    const { doc } = await readDocx(wordFile());
    const secs = sectionsOf(doc);
    expect(secs.map((s) => hasTitlePg(s.hf))).toEqual([true, false, false]);
    expect(secs[1].linked).toBe(true);
    // the linked section's first page shows the usual header
    expect(secs[1].hf.header).toEqual(secs[0].hf.header);
    expect(secs.map((s) => s.border?.style ?? null)).toEqual([null, null, 'double']);
    expect(doc.pageBorder).toBeUndefined();
  });

  it('lays out each page with its section\'s border', async () => {
    const { doc } = await readDocx(wordFile());
    const lay = new DocLayouter({ measure: (s: string, size: number) => s.length * size * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }).layout(doc);
    expect(lay.pages.map((pg) => pg.border?.style ?? null)).toEqual([null, null, 'double']);
  });

  it('saves titlePg only on the section that had it, and the border only on its own section', async () => {
    const { doc } = await readDocx(wordFile());
    for (let i = 0; i < 2; i++) {
      const saved = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
      const s = sectPrs(saved);
      expect(s).toHaveLength(3);
      expect(s.map((x) => x.includes('<w:titlePg/>'))).toEqual([true, false, false]);
      expect(s.map((x) => x.includes('<w:pgBorders'))).toEqual([false, false, true]);
      expect(s[2]).toContain('<w:top w:val="double" w:sz="24" w:space="24" w:color="1B7F79"/>');
      // the next round, from this one
      Object.assign(doc, (await readDocx(await writeDocx(doc, deps))).doc);
    }
  });

  it('keeps a document-wide border on every section, as before', async () => {
    const { doc } = await readDocx(wordFile());
    const all = changeSection(doc, 2, { ownBorder: undefined });
    all.pageBorder = { style: 'single', width: 0.5, color: '#000000', from: 'page', space: 24 };
    const saved = strFromU8(unzipSync(await writeDocx(all, deps))['word/document.xml']);
    expect(sectPrs(saved).map((x) => x.includes('<w:pgBorders'))).toEqual([true, true, true]);
  });

  it('gives a linked section its own Different First Page, or none, over the one before\'s', () => {
    const titled = { ...defaultHeaderFooter(), header: ['a', '', ''] as [string, string, string], firstPage: true, first: { header: ['T', '', ''] as [string, string, string], footer: ['', '', ''] as [string, string, string] }, onFirst: true };
    expect(linkedHf(titled)).toBe(titled);
    expect(linkedHf(titled, true)).toBe(titled);
    const plain = linkedHf(titled, false);
    expect(hasTitlePg(plain)).toBe(false);
    expect(plain.header).toEqual(['a', '', '']);
    // a first page of its own with nothing before to show there: an empty one
    const untitled = { ...defaultHeaderFooter(), numbers: 'none' as const };
    const own = linkedHf(untitled, true);
    expect(hasTitlePg(own)).toBe(true);
    expect(own.first).toEqual({ header: ['', '', ''], footer: ['', '', ''] });
    // through a section without one, a later section with a first page again shows the first one's
    expect(linkedHf(plain, true).first).toEqual(titled.first);
  });

  it('keeps a section\'s own Different First Page when changed while linked, and when linked again', async () => {
    const { doc } = await readDocx(wordFile());
    // section 2 (linked) takes a first page of its own: section 1's first page header shows there
    const on = changeSection(doc, 1, { titlePg: true });
    const s = sectionsOf(on);
    expect(s[1].linked).toBe(true);
    expect(hasTitlePg(s[1].hf)).toBe(true);
    expect(s[1].hf.first?.header).toEqual(s[0].hf.first?.header);
    // a section of its own linked again (Link to Previous) keeps what it had
    const own = changeSection(doc, 1, { hf: { ...sectionsOf(doc)[1].hf }, linked: false });
    const relinked = changeSection(own, 1, { linked: true, titlePg: false });
    expect(hasTitlePg(sectionsOf(relinked)[1].hf)).toBe(false);
  });

  it('writes the first page header of a section whose linked follower has a first page and it hasn\'t', async () => {
    const { doc } = await readDocx(wordFile());
    // section 1 without a first page, section 2 linked with one: section 1's first page header is written for it
    const t = changeSection(changeSection(doc, 0, { hf: { ...sectionsOf(doc)[0].hf, firstPage: undefined, onFirst: true } }), 1, { titlePg: true });
    const saved = strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
    const s = sectPrs(saved);
    expect(s.map((x) => x.includes('<w:titlePg/>'))).toEqual([false, true, false]);
    expect(s[0]).toContain('w:type="first"');
    // opened again: section 2's first page still shows that header, and the next save writes the same
    const again = (await readDocx(await writeDocx(t, deps))).doc;
    expect(sectionsOf(again)[1].hf.first?.header).toEqual(['Title page head', '', '']);
    expect(sectPrs(strFromU8(unzipSync(await writeDocx(again, deps))['word/document.xml']))).toEqual(s);
  });

  it('shows the first page of a later section with a first page, through a section without one, as the owner has it', async () => {
    const { doc } = await readDocx(wordFile());
    // section 3 linked too, with a first page again: section 1's first page header, numbered as there
    const t = changeSection(doc, 2, { titlePg: true });
    const s = sectionsOf(t);
    expect(s[2].hf).toBe(s[0].hf);
    expect(hasTitlePg(s[1].hf)).toBe(false);
  });

  it('gives no border to a section without one beside a document border, and copies a section\'s own to a new section', async () => {
    const { doc } = await readDocx(wordFile());
    const t = { ...doc, pageBorder: { style: 'single' as const, width: 0.5, color: '#000000', from: 'page' as const, space: 24 } };
    const none = changeSection(t, 1, { ownBorder: null });
    expect(sectionsOf(none).map((s) => s.border?.style ?? null)).toEqual(['single', null, 'double']);
    const saved = strFromU8(unzipSync(await writeDocx(none, deps))['word/document.xml']);
    expect(sectPrs(saved).map((x) => x.includes('<w:pgBorders'))).toEqual([true, false, true]);
    expect(newBreak(sectionsOf(none)[2], 'nextPage').pageBorder?.style).toBe('double');
  });
});

describe('Different First Page of a linked section whose owner only leaves off the first page number', () => {
  it('gives it a first page of its own (an empty one), so the box can be ticked', () => {
    const owner = { ...defaultHeaderFooter(), numbers: 'footer-center' as const, onFirst: false };
    expect(hasTitlePg(owner)).toBe(true);
    const own = linkedHf(owner, true);
    expect(own.firstPage).toBe(true);
    expect(own.first).toEqual({ header: ['', '', ''], footer: ['', '', ''] });
    expect(linkedHf(owner, false).onFirst).toBe(true);
  });
});

describe('a blank first page in a Word file (#1119 review)', () => {
  // ECMA-376 Part 1, §17.10.6 titlePg: with Different First Page, the first page shows the first
  // header (§17.10.5 headerReference w:type="first"); an empty one, or none in the first section, is blank
  const zones = (a: string, b = '', c = ''): [string, string, string] => [a, b, c];

  it('keeps a blank first-page header blank when saved and opened again, not the other pages\' header', async () => {
    const { newDocument } = await import('../src/document/document');
    const d = newDocument();
    d.hf = { ...d.hf, header: zones('', 'Chapter 2'), footer: zones(''), numbers: 'none', firstPage: true, first: { header: zones(''), footer: zones('') } };
    const saved = await writeDocx(d, deps);
    // (the file says so: an empty first-page header of its own)
    expect(strFromU8(unzipSync(saved)['word/document.xml'])).toContain('<w:headerReference w:type="first"');
    const back = (await readDocx(saved)).doc.hf;
    expect(back.header).toEqual(zones('', 'Chapter 2'));
    expect(back.firstPage).toBe(true);
    expect(back.first?.header).toEqual(zones(''));
  });

  it('reads Word\'s Different First Page with an empty first-page header as a blank first page', async () => {
    const body = p('one', `<w:headerReference w:type="default" r:id="rH1"/><w:headerReference w:type="first" r:id="rH2"/>${PG}<w:titlePg/>`);
    const files = {
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rH1" Type="${R}header" Target="header1.xml"/><Relationship Id="rH2" Type="${R}header" Target="header2.xml"/></Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr>${PG}</w:sectPr></w:body></w:document>`),
      'word/header1.xml': strToU8(hdr('Example Lab')),
      'word/header2.xml': strToU8(`<?xml version="1.0"?><w:hdr ${W}><w:p/></w:hdr>`),
    };
    const hf = (await readDocx(zipSync(files))).doc.hf;
    expect(hf.firstPage).toBe(true);
    expect(hf.first?.header).toEqual(zones(''));
  });

  it('writes the other pages\' header on a first page that is only without its number', async () => {
    const { newDocument } = await import('../src/document/document');
    const d = newDocument();
    d.hf = { ...d.hf, header: zones('', 'Chapter 2'), footer: zones(''), numbers: 'footer-center', onFirst: false, firstPage: false, first: undefined };
    const f = unzipSync(await writeDocx(d, deps));
    const doc = strFromU8(f['word/document.xml']);
    const id = /<w:headerReference w:type="first" r:id="([^"]+)"/.exec(doc)?.[1];
    const rel = [...strFromU8(f['word/_rels/document.xml.rels']).matchAll(/<Relationship [^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`));
    const target = /Target="([^"]+)"/.exec(rel ?? '')?.[1];
    expect(strFromU8(f[`word/${target}`])).toContain('Chapter 2');
  });
});

describe('a first page only without its number, saved to Word (#1147 outside review)', () => {
  // ECMA-376 Part 1, §17.10.5 headerReference: a section without a reference of a type takes the section before's of
  // that type; §17.10.6 titlePg: with it, the first page shows the "first" header and footer
  const zones = (a: string, b = '', c = ''): [string, string, string] => [a, b, c];
  /** Each section's references of `type` (header and footer), as the parts' text they point to. */
  function partsOf(f: Record<string, Uint8Array>, type: string): string[][] {
    const doc = strFromU8(f['word/document.xml']);
    const rels = strFromU8(f['word/_rels/document.xml.rels']);
    const target = (id: string) => { const rel = [...rels.matchAll(/<Relationship [^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`)); return /Target="([^"]+)"/.exec(rel ?? '')?.[1] ?? ''; };
    return [...doc.matchAll(/<w:sectPr>[\s\S]*?<\/w:sectPr>/g)].map((m) => [...m[0].matchAll(/<w:(?:header|footer)Reference w:type="([a-z]+)" r:id="([^"]+)"\/>/g)].filter((r) => r[1] === type).map((r) => strFromU8(f[`word/${target(r[2])}`])));
  }

  it('gives a later linked section with its own Different First Page a blank first page, not the owner\'s running header', async () => {
    const { newDocument } = await import('../src/document/document');
    const d = newDocument();
    d.hf = { ...d.hf, header: zones('', 'Chapter 2'), footer: zones('Example Lab'), numbers: 'footer-center', onFirst: false, firstPage: false, first: undefined };
    d.runs = [{ text: 'one\ntwo' }];
    d.paras = [d.paras[0], { ...d.paras[0], section: { kind: 'nextPage', titlePg: true } }];
    // (as shown here: the linked section's first page blank)
    expect(sectionsOf(d)[1].hf.first).toEqual({ header: zones(''), footer: zones('') });
    const f = unzipSync(await writeDocx(d, deps));
    const firsts = partsOf(f, 'first');
    // the owner's first page keeps the running header and footer (without the number)
    expect(firsts[0].join('')).toContain('Chapter 2');
    // the linked section has first page parts of its own, blank
    expect(firsts[1]).toHaveLength(2);
    expect(firsts[1].join('')).not.toContain('Chapter 2');
    expect(firsts[1].join('')).not.toContain('Example Lab');
  });

  it('leaves the page number field out of a formatted footer copied onto a first page without its number', async () => {
    const { newDocument } = await import('../src/document/document');
    const d = newDocument();
    d.objects = { ...d.objects, 7: { kind: 'field', code: 'page' } };
    d.hf = { ...d.hf, header: zones(''), footer: zones('Page'), numbers: 'footer-center', onFirst: false, firstPage: false, first: undefined,
      bodies: { footer: { runs: [{ text: 'Page ' }, { obj: 7, text: '￼' }], paras: [{}] } } } as typeof d.hf;
    const f = unzipSync(await writeDocx(d, deps));
    const [defaults] = partsOf(f, 'default'), [firsts] = partsOf(f, 'first');
    const footer = (parts: string[]) => parts.find((x) => x.includes('<w:ftr')) ?? '';
    expect(footer(defaults)).toContain('PAGE');
    // (the first page footer still says "Page", as shown here, but no number)
    expect(footer(firsts)).toContain('Page');
    expect(footer(firsts)).not.toMatch(/instrText[^>]*>\s*PAGE\b|w:instr="\s*PAGE\b/);
  });
});
