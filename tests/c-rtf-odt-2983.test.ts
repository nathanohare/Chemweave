// @vitest-environment jsdom
//
// Rich Text and OpenDocument files, coordinators #2983: a heading whose own style names a list style, a later master
// page's paper, margins and columns, the Unicode half of a {\upr ...}, and the first section's header on even pages. OpenDocument elements as the OpenDocument 1.3 standard (OASIS, part 3) defines them, RTF ones as the
// Rich Text Format Specification 1.9.1 does. Every file is built here; the texts hold no chemistry.

import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { defaultHeaderFooter, newDocument, type DocText } from '../src/document/document';
import { sectionsOf } from '../src/document/sections';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { listMarkers } from '../src/text/paragraphs';
import * as rt from '../src/richtext';

// ---------------------------------------------------------------- OpenDocument

const NS = `${'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ')} xmlns:xlink="http://www.w3.org/1999/xlink"`;
interface Parts { styles?: string; layouts?: string; masters?: string }
function odt(body: string, p: Parts = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:automatic-styles/><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const masters = p.masters ?? '<style:master-page style:name="Standard" style:page-layout-name="pl"/>';
  const styles = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${NS}><office:styles>${p.styles ?? ''}</office:styles><office:automatic-styles>${p.layouts ?? ''}</office:automatic-styles><office:master-styles>${masters}</office:master-styles></office:document-styles>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]]);
}
const P = (s: string, style = '') => `<text:p${style ? ` text:style-name="${style}"` : ''}>${s}</text:p>`;
const h = (n: number, s: string, style = '') => `<text:h text:outline-level="${n}"${style ? ` text:style-name="${style}"` : ''}>${s}</text:h>`;
const outlineLevel = (n: number) => `<text:outline-level-style text:level="${n}" style:num-format="1" style:num-suffix="." text:display-levels="1"/>`;
const OUTLINE = `<text:outline-style style:name="Outline">${[1, 2, 3].map(outlineLevel).join('')}</text:outline-style>`;
const BULLETS = '<text:list-style style:name="Bullets"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/></text:list-style>';
const LETTERS = '<text:list-style style:name="Letters"><text:list-level-style-number text:level="1" style:num-format="a" style:num-suffix=")"/></text:list-style>';
const headingStyle = (name: string, list: string) => `<style:style style:name="${name}" style:family="paragraph" style:list-style-name="${list}"/>`;

// (the headings' own numbering, text:outline-style, ODF 1.3 Part 3, 16.34, is for a heading whose paragraph style
// names no list style of its own; one that names another, style:list-style-name, 19.509, is left out of it, and
// LibreOffice shows such a heading without a number, without a bullet and without counting it among the rest)
describe('a heading in an .odt file whose own style names a list style', () => {
  it('is left out of the headings’ numbering, which goes on without counting it', () => {
    const styles = OUTLINE + BULLETS + LETTERS + headingStyle('Bulleted', 'Bullets') + headingStyle('Lettered', 'Letters');
    const d = readOdt(odt(h(1, 'A') + h(1, 'B', 'Bulleted') + h(1, 'C', 'Lettered') + h(1, 'D', 'Lettered') + h(1, 'E'), { styles })).doc;
    expect(listMarkers(d.paras)).toEqual(['1.', null, null, null, '2.']);
  });

  it('is left out of every list where its style names none at all (style:list-style-name="")', () => {
    const styles = `${OUTLINE}<style:style style:name="Plain" style:family="paragraph" style:list-style-name=""/>`;
    const d = readOdt(odt(h(1, 'A') + h(1, 'B', 'Plain') + h(1, 'C'), { styles })).doc;
    expect(listMarkers(d.paras)).toEqual(['1.', null, '2.']);
  });

  it('keeps the headings’ numbering where the style names the same list style it uses', () => {
    const styles = `${OUTLINE}<style:style style:name="Outlined" style:family="paragraph" style:list-style-name="Outline"/>`;
    const d = readOdt(odt(h(1, 'A') + h(1, 'B', 'Outlined'), { styles })).doc;
    expect(listMarkers(d.paras)).toEqual(['1.', '2.']);
  });
});

// (style:master-page-name on a paragraph style, ODF 1.3 Part 3, 19.505: a page of that master page starts there)
describe('a paragraph of an .odt file whose style names another master page', () => {
  const LAYOUTS = '<style:page-layout style:name="pl"><style:page-layout-properties fo:page-width="600pt" fo:page-height="800pt" fo:margin-left="72pt" fo:margin-right="72pt"/></style:page-layout>' +
    '<style:page-layout style:name="wide"><style:page-layout-properties fo:page-width="800pt" fo:page-height="600pt" fo:margin-left="36pt" fo:margin-right="36pt"><style:columns fo:column-count="2" fo:column-gap="10pt"/></style:page-layout-properties></style:page-layout>';
  const MASTERS = '<style:master-page style:name="Standard" style:page-layout-name="pl"/><style:master-page style:name="Wide" style:page-layout-name="wide"/>';
  const shape = (d: DocText) => sectionsOf(d).map((s) => [s.first, s.end, s.page.w, s.page.h, s.page.left, s.page.cols ?? 1]);
  const named = (name: string) => `<style:style style:name="Next" style:family="paragraph" style:master-page-name="${name}"/>`;

  it('starts a section laid out as that master page says', () => {
    const d = readOdt(odt(P('one') + P('two', 'Next') + P('three'), { styles: named('Wide'), layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 1, 600, 800, 72, 1], [1, 3, 800, 600, 36, 2]]);
  });

  it('goes back to the page the text started on where it names that master page again', () => {
    const styles = `${named('Wide')}<style:style style:name="Back" style:family="paragraph" style:master-page-name="Standard"/>`;
    const d = readOdt(odt(P('one') + P('two', 'Next') + P('three', 'Back'), { styles, layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 1, 600, 800, 72, 1], [1, 2, 800, 600, 36, 2], [2, 3, 600, 800, 72, 1]]);
  });

  it('begins a page of its own, and no section, where the master page is the one the text is on', () => {
    const d = readOdt(odt(P('one') + P('two', 'Next'), { styles: named('Standard'), layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 2, 600, 800, 72, 1]]);
    expect(d.paras[1].pageBreak).toBe(true);
  });

  it('begins a page of its own where the styles have no master page of that name', () => {
    const d = readOdt(odt(P('one') + P('two', 'Next'), { styles: named('Gone'), layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 2, 600, 800, 72, 1]]);
    expect(d.paras[1].pageBreak).toBe(true);
  });

  // (style:page-number on the same style, 20.328: the page it begins is both laid out by its master page and numbered anew)
  it('starts the page numbers again on that page where its style says so', () => {
    const styles = '<style:style style:name="Next" style:family="paragraph" style:master-page-name="Wide"><style:paragraph-properties style:page-number="5"/></style:style>';
    const d = readOdt(odt(P('one') + P('two', 'Next'), { styles, layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 1, 600, 800, 72, 1], [1, 2, 800, 600, 36, 2]]);
    expect(d.paras[1].section?.restart).toBe(5);
  });

  // (style:next-style-name, 19.510: a master page one page long, as LibreOffice's own First Page is, which the page
  // after it leaves; the text after it is not on it, so it lays out no section here)
  it('begins a page of its own where that master page lasts one page only', () => {
    const masters = '<style:master-page style:name="Standard" style:page-layout-name="pl"/><style:master-page style:name="Wide" style:page-layout-name="wide" style:next-style-name="Standard"/>';
    const d = readOdt(odt(P('one') + P('two', 'Next'), { styles: named('Wide'), layouts: LAYOUTS, masters })).doc;
    expect(shape(d)).toEqual([[0, 2, 600, 800, 72, 1]]);
    expect(d.paras[1].pageBreak).toBe(true);
  });

  it('lays out the page of a table whose own style names it, and the text after it', () => {
    const styles = '<style:style style:name="TW" style:family="table" style:master-page-name="Wide"/>';
    const body = `${P('one')}<table:table table:style-name="TW"><table:table-column/><table:table-row><table:table-cell>${P('c')}</table:table-cell></table:table-row></table:table>${P('after')}`;
    const d = readOdt(odt(body, { styles, layouts: LAYOUTS, masters: MASTERS })).doc;
    expect(shape(d)).toEqual([[0, 1, 600, 800, 72, 1], [1, 3, 800, 600, 36, 2]]);
  });
});

// ---------------------------------------------------------------- Rich Text

const rtfBytes = (s: string) => new TextEncoder().encode(s);
const rtfText = (b: Uint8Array) => new TextDecoder().decode(b);

// ({\upr{the text in the file's own letters}{\*\ud{the same text in Unicode}}}: RTF 1.9.1, Unicode RTF)
describe('the two halves of a {\\upr …} in a Rich Text file', () => {
  it('keeps the Unicode half, not the half written in the file’s own letters', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\ansi A{\\upr{pi}{\\*\\ud{\\u960 ?}}}B\\par}'));
    expect(rt.plainText(doc.runs).trim()).toBe('AπB');
  });

  it('reads what is in the Unicode half as text of its own, groups and all', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\ansi {\\upr{plain}{\\*\\ud{{\\b bold }{\\i it}}}}\\par}'));
    expect(doc.runs.filter((r) => r.text.trim()).map((r) => [r.text.trim(), !!r.bold, !!r.italic])).toEqual([['bold', true, false], ['it', false, true]]);
  });

  // (the specification's own example: {\upr{\*\bkmkstart LabName}{\*\ud{\*\bkmkstart Lab\u915 Gname}}})
  it('takes the Unicode half even where the other half is a destination of its own', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\ansi {\\upr{\\*\\bkmkstart LabName}{\\*\\ud{\\*\\bkmkstart Lab\\u915 Gname}}}text{\\*\\bkmkend LabName}\\par}'));
    expect(doc.paras[0].marks).toEqual(['LabΓname']);
  });

  it('leaves the text round it as it is', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\ansi before {\\upr{a}{\\*\\ud{b}}} after\\par}'));
    expect(rt.plainText(doc.runs).trim()).toBe('before b after');
  });
});

// (\facingp, Different Odd & Even Pages, is the document's in RTF, so every section has it: RTF 1.9.1, Document
// Formatting Properties; \headerl and \headerr, the even and odd pages' headers, are under Headers and Footers)
describe('a Rich Text file saved with one section that has Different Odd & Even Pages', () => {
  const doc = (): DocText => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'one\ntwo' }], paras: [{}, { section: { kind: 'nextPage', page: { ...newDocument().page }, hf: { ...defaultHeaderFooter(), header: ['', 'Second', ''], oddEven: true, even: { header: ['', 'Even two', ''], footer: ['', '', ''] } } } }] };
    t.hf = { ...defaultHeaderFooter(), header: ['', 'First', ''] };
    return t;
  };

  it('shows the first section’s own header on its even pages too', async () => {
    const out = rtfText(await writeRtf(doc()));
    // (the first section's groups, before the second section's \sect: its odd pages' and its even pages' both hold it)
    const first = out.split(/\\sect(?![a-z])/)[0];
    expect([...first.matchAll(/\\(header[lr])\b/g)].map((m) => m[1])).toEqual(['headerr', 'headerl']);
    expect(first.match(/First/g)).toHaveLength(2);
    const back = readRtf(rtfBytes(out)).doc;
    const heads = sectionsOf(back).map((s) => [s.hf.header[1], s.hf.even?.header[1] ?? '']);
    expect(heads).toEqual([['First', 'First'], ['Second', 'Even two']]);
  });

  it('writes no even-page header for a first section whose own header is empty', async () => {
    const t = doc();
    t.hf = { ...defaultHeaderFooter(), header: ['', '', ''] };
    const out = rtfText(await writeRtf(t));
    expect((out.match(/\{\\headerl/g) ?? []).length).toBe(1);
  });

  it('leaves a document with no Different Odd & Even Pages anywhere as it was', async () => {
    const t = doc();
    t.paras[1] = { section: { kind: 'nextPage', page: { ...newDocument().page }, hf: { ...defaultHeaderFooter(), header: ['', 'Second', ''] } } };
    const out = rtfText(await writeRtf(t));
    expect((out.match(/\\header[lr]/g) ?? []).length).toBe(0);
    expect(sectionsOf(readRtf(rtfBytes(out)).doc).map((s) => s.hf.header[1])).toEqual(['First', 'Second']);
  });
});
