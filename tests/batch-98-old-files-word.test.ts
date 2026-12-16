// @vitest-environment jsdom
//
// Word, RTF and ODT files: flipped structures noted as mirrored, page counts, tracked deletions in
// RTF, hidden header text and even-page headers. Files are built here in code.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, type DocxDeps } from '../src/io/docx';
import { writeDocumentFile, documentSaveNote } from '../src/io/doc-files';
import { hasChangesAnywhere } from '../src/document/revisions';
import { newDocument, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { Doc } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const NS = 'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);

/** A .docx of `body`, with more parts and relationships of the main part. */
function wordFile(body: string, extra: Record<string, Uint8Array | string> = {}, rels = '', sect = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W} ${NS}><w:body>${body}<w:sectPr>${sect}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`),
  };
  for (const [k, v] of Object.entries(extra)) files[k] = typeof v === 'string' ? strToU8(v) : v;
  return zipSync(files);
}

describe('a structure flipped in Word', () => {
  // a ChemDraw object (opened as a structure) flipped across (VML style flip:x, ECMA-376 Part 4, 19.1.2.19)
  const cdx = new Uint8Array([0x56, 0x6a, 0x43, 0x44, 0x30, 0x31, 0x30, 0x30, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const obj = (flip: string) => `<w:p><w:r><w:object><v:shape style="width:60pt;height:30pt${flip ? `;flip:${flip}` : ''}"><v:imagedata r:id="rId5"/></v:shape><o:OLEObject Type="Embed" ProgID="ChemDraw.Document.6.0" r:id="rIdO"/></w:object></w:r></w:p>`;
  const rels = `<Relationship Id="rId5" Type="${R}image" Target="media/image1.png"/><Relationship Id="rIdO" Type="${R}oleObject" Target="embeddings/oleObject1.bin"/>`;
  /** Butan-2-ol's skeleton, C2's OH wedged or plain. */
  const butanol = (wedge: boolean) => {
    const d = new Doc();
    const L = d.style.bondLength;
    d.edit('Draw', () => {
      const c = [0, 1, 2, 3].map((k) => d.addAtom(200 + k * L * 0.87, 200 + (k % 2) * L * 0.5, 6).id);
      for (let k = 0; k < 3; k++) d.addBond(c[k], c[k + 1], 1);
      d.addBond(c[1], d.addAtom(200 + L * 0.87, 200 + L * 1.5, 8, { label: 'OH' }).id, 1, wedge ? 'wedge' : 'solid');
    });
    return d.contents();
  };
  const read = async (flip: string, wedge = true) => {
    const deps: DocxDeps & Record<string, unknown> = { async picture() { return null; }, async svgToPng() { return PNG; }, convertChemDraw: true, chemdraw: () => butanol(wedge), drawingSize: () => ({ w: 60, h: 30 }) };
    const got = await readDocx(wordFile(obj(flip), { 'word/media/image1.png': PNG, 'word/embeddings/oleObject1.bin': cdx }, rels), deps);
    const o = Object.values(got.doc.objects)[0] as { kind: string; flipH?: boolean };
    expect(o.kind).toBe('drawing');
    return got.warnings.some((w) => /other enantiomer/.test(w));
  };

  it('is noted as shown mirrored when it shows a configuration', async () => {
    expect(await read('x')).toBe(true);
    expect(await read('y')).toBe(true);
  });
  it('but not when flipped both ways (a half turn), unflipped, or with no configuration shown', async () => {
    expect(await read('x y')).toBe(false);
    expect(await read('')).toBe(false);
    expect(await read('x', false)).toBe(false);
  });
});

describe('the number of pages a NUMPAGES field shows in RTF and ODT', () => {
  // a document whose one paragraph holds a NUMPAGES field, laid out (as the app tells the writers) on 7 pages
  const withPagesField = (): DocText => {
    const d = newDocument();
    return { ...d, objects: { 1: { kind: 'field', code: 'numpages' } as DocObject }, runs: [{ ...runStyleOf(d.styles.Normal), text: OBJECT_CHAR, obj: 1 }], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  const deps: DocxDeps = { async picture() { return null; }, async svgToPng() { return PNG; }, pages: () => ['1'], pageCount: () => 7 };

  it('is the page count of the document as laid out, in RTF', async () => {
    const rtf = new TextDecoder().decode(await writeDocumentFile(withPagesField(), 'x.rtf', deps));
    expect(rtf).toMatch(/\\fldinst\{ NUMPAGES \}\}\{\\fldrslt\{\{[^}]* 7\}/);
  });

  it('is the page count of the document as laid out, in ODT', async () => {
    const xml = strFromU8(unzipSync(await writeDocumentFile(withPagesField(), 'x.odt', deps))['content.xml']);
    expect(xml).toMatch(/<text:page-count[^>]*>7<\/text:page-count>/);
  });

  // the same field in the footer ("Page 1 of 7"), the body plain text
  const inFooter = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return {
      ...d, objects: { 1: { kind: 'field', code: 'numpages' } as DocObject }, runs: [{ ...N, text: 'Body' }], paras: [paraFromStyle(d.styles.Normal, {})],
      hf: { ...d.hf, bodies: { footer: { runs: [{ ...N, text: 'of ' }, { ...N, text: OBJECT_CHAR, obj: 1 }], paras: [paraFromStyle(d.styles.Normal, {})] } } } as DocText['hf'],
    };
  };

  it('in a footer is the page count too, in RTF and ODT', async () => {
    const rtf = new TextDecoder().decode(await writeDocumentFile(inFooter(), 'x.rtf', deps));
    expect(rtf).toMatch(/\\fldinst\{ NUMPAGES \}\}\{\\fldrslt\{\{[^}]* 7\}/);
    const files = unzipSync(await writeDocumentFile(inFooter(), 'x.odt', deps));
    const xml = Object.entries(files).filter(([k]) => k.endsWith('.xml')).map(([, v]) => strFromU8(v)).join('');
    expect(xml).toMatch(/<text:page-count[^>]*>7<\/text:page-count>/);
  });
});

describe('saved as RTF with tracked changes', () => {
  it('the save message says tracked deletions stay in the file, as the RTF keeps them', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Kept ' }, { ...N, text: 'deleted', rev: 'del|Researcher|2026-01-05T09:00:00Z' }], paras: [paraFromStyle(d.styles.Normal, {})] };
    const rtf = new TextDecoder().decode(await writeDocumentFile(t, 'x.rtf', { async picture() { return null; }, async svgToPng() { return PNG; } }));
    // (RTF's revision mark for deleted text, \\deleted: RTF Specification 1.9.1, "Revision marks")
    expect(rtf).toMatch(/\\deleted[^}]*deleted/);
    const note = documentSaveNote('x.rtf', hasChangesAnywhere(t));
    expect(note).not.toMatch(/and tracked changes are saved accepted/);
    expect(note).toMatch(/deleted text is still in the file/);
    // (OpenDocument accepts them all, and its writer says so, once: the save message doesn't say it again)
    expect(documentSaveNote('x.odt', hasChangesAnywhere(t))).not.toMatch(/tracked/);
    const said: string[] = [];
    await writeDocumentFile(t, 'x.odt', { async picture() { return null; }, async svgToPng() { return PNG; } }, said);
    expect(said.join(' ')).toMatch(/Tracked changes were accepted in the OpenDocument file/);
  });

  it('a document with no tracked changes gets the shorter message, saying nothing of them', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const plain: DocText = { ...d, runs: [{ ...N, text: 'Kept' }], paras: [paraFromStyle(d.styles.Normal, {})] };
    expect(hasChangesAnywhere(plain)).toBe(false);
    for (const name of ['x.rtf', 'x.odt']) {
      const note = documentSaveNote(name, hasChangesAnywhere(plain));
      expect(note).toMatch(/any structures are kept as pictures/);
      expect(note).not.toMatch(/tracked/);
    }
    // a tracked change in a header counts
    const inHeader: DocText = { ...plain, hf: { ...d.hf, bodies: { header: { runs: [{ ...N, text: 'x', rev: 'ins|Researcher|2026-01-05T09:00:00Z' }], paras: [paraFromStyle(d.styles.Normal, {})] } } } as DocText['hf'] };
    expect(hasChangesAnywhere(inHeader)).toBe(true);
  });
});

describe('Word headers and footers', () => {
  const HDR = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const part = (kind: 'hdr' | 'ftr', body: string) => `<?xml version="1.0"?><w:${kind} ${HDR}>${body}</w:${kind}>`;
  const plain = (text: string, align = 'left') => `<w:p><w:pPr><w:jc w:val="${align}"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const pageNum = (align: string) => `<w:p><w:pPr><w:jc w:val="${align}"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
  /** A document whose section has these headers and footers (ECMA-376 Part 1, 17.10.5 headerReference, 17.10.2 footerReference), with Different Odd & Even Pages (17.10.1 evenAndOddHeaders) when `even`. */
  const withHf = (parts: Record<string, string>, even: boolean) => {
    const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${R}${type}" Target="${target}"/>`;
    const names = Object.keys(parts);
    const rels = names.map((n) => rel(`rId${n}`, n.startsWith('header') ? 'header' : 'footer', `${n}.xml`)).join('') + rel('rIdS', 'settings', 'settings.xml');
    const refs = names.map((n) => `<w:${n.startsWith('header') ? 'header' : 'footer'}Reference w:type="${/2$/.test(n) ? 'even' : 'default'}" r:id="rId${n}"/>`).join('');
    const extra: Record<string, string> = { 'word/settings.xml': `<?xml version="1.0"?><w:settings ${HDR}>${even ? '<w:evenAndOddHeaders/>' : ''}</w:settings>` };
    for (const [n, x] of Object.entries(parts)) extra[`word/${n}.xml`] = x;
    return wordFile('<w:p><w:r><w:t>Body</w:t></w:r></w:p>', extra, rels, refs);
  };

  it('an even page header the same as the others\' is still shown on even pages when only the footer differs', async () => {
    // mirrored page numbers in the footers (right on odd pages, left on even), one header for both
    const { doc } = await readDocx(withHf({
      header1: part('hdr', plain('Example Lab')), header2: part('hdr', plain('Example Lab')),
      footer1: part('ftr', pageNum('right')), footer2: part('ftr', pageNum('left')),
    }, true));
    expect(doc.hf.oddEven).toBe(true);
    const evenHeader = doc.hf.bodies?.evenHeader ? doc.hf.bodies.evenHeader.runs.map((r) => r.text).join('') : doc.hf.even?.header.join('');
    expect(evenHeader).toContain('Example Lab');
  });

  it('hidden text in a header stays hidden', async () => {
    const hidden = '<w:p><w:r><w:t xml:space="preserve">Example Lab</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t xml:space="preserve"> draft 3</w:t></w:r></w:p>';
    const { doc } = await readDocx(withHf({ header1: part('hdr', hidden) }, false));
    // (as plain text in the three places it would show: kept as Word's paragraphs, the run hidden)
    expect(doc.hf.header.join(' ')).not.toContain('draft');
    // (kept as Word's paragraphs, the hidden run as hidden text, shown as nothing)
    const runs = doc.hf.bodies?.header?.runs ?? [];
    expect(runs.map((r) => r.text).join('')).toContain('Example Lab');
    expect(runs.map((r) => r.text).join('')).not.toContain('draft');
    const kept = runs.map((r) => (r.obj !== undefined ? doc.objects[r.obj] : undefined)).find((o) => o?.kind === 'field');
    expect(kept).toMatchObject({ kind: 'field', code: 'hidden' });
  });

  it('a hidden tab or page number in a header neither moves its text nor numbers the pages', async () => {
    const tab = '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:tab/></w:r><w:r><w:t xml:space="preserve">Example Lab</w:t></w:r></w:p>';
    const one = (await readDocx(withHf({ header1: part('hdr', tab) }, false))).doc;
    expect(one.hf.header[1]).not.toContain('Example Lab');
    expect(one.hf.bodies?.header?.runs.map((r) => r.text).join('')).toContain('Example Lab');
    const field = '<w:p><w:r><w:t xml:space="preserve">Example Lab </w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p>';
    const two = (await readDocx(withHf({ header1: part('hdr', field) }, false))).doc;
    expect(two.hf.bodies?.header).toBeDefined();
    // (numbered as the same header with no page number is)
    const none = (await readDocx(withHf({ header1: part('hdr', plain('Example Lab')) }, false))).doc;
    expect(two.hf.numbers).toEqual(none.hf.numbers);
  });
});
