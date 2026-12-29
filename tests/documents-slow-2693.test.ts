// @vitest-environment jsdom
//
// Small Word files and texts that took far too long to open or lay out (coordinators #2693). The files are written here by hand from
// the names of ECMA-376 Part 1, not made in Word.
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx';
import { ommlToTex } from '../src/document/math';
import { layoutText } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { type DocText } from '../src/document/document';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const u8 = (s: string) => new Uint8Array(strToU8(s));
/** A Word file of these paragraphs, with these parts beside them (their paths in the word folder, but for customXml). */
function docx(body: string, more: Record<string, [type: string, xml: string]> = {}): Uint8Array {
  const target = (p: string) => (p.startsWith('customXml/') ? `../${p}` : p);
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.entries(more).map(([p, [type]], i) => `<Relationship Id="rId${i + 1}" Type="${R}${type}" Target="${target(p)}"/>`).join('')}</Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(more).map(([p, [, xml]]) => [p.startsWith('customXml/') ? p : `word/${p}`, u8(xml)])),
  });
}
const comments = (each: string[]): [string, string] => ['comments', `<?xml version="1.0"?><w:comments ${W}>${each.map((x, i) => `<w:comment w:id="${i}" w:author="Researcher">${x}</w:comment>`).join('')}</w:comments>`];
/** How long this takes, in milliseconds. */
async function took(work: () => unknown): Promise<number> { const t = performance.now(); await work(); return performance.now() - t; }

describe('small files with many copies of one part', () => {
  it('a paragraph of 4,000 words with a soft hyphen each is laid out in step with its length', async () => {
    const lay = (n: number) => layoutText({ runs: [{ text: 'ab\u00ad'.repeat(n) }], justify: 'left', boxes: true, wrap: 400 } as never, 10, ((t: string, s: number) => arialWidth(t, s, false)) as never);
    lay(500);
    expect(await took(() => lay(4000))).toBeLessThan(4000);
  }, 60_000);

  it('an equation of 48,000 parts is read in step with its length', async () => {
    const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
    const x = new DOMParser().parseFromString(`<m:oMath xmlns:m="${M}">${'<m:r><m:t>sin</m:t></m:r><m:r><m:t>x</m:t></m:r>'.repeat(24000)}</m:oMath>`, 'application/xml').documentElement;
    let tex = '';
    expect(await took(() => { tex = ommlToTex(x); })).toBeLessThan(6000);
    expect(tex.length).toBeGreaterThan(24000);
  }, 60_000);

  it.each(['first to last', 'last to first'])('12,000 comments at one place are read in step with their number (%s)', async (order) => {
    const n = 12_000, ids = Array.from({ length: n }, (_, i) => (order === 'first to last' ? i : n - 1 - i));
    const file = docx(`<w:p><w:r><w:t>Words</w:t></w:r>${ids.map((i) => `<w:r><w:commentReference w:id="${i}"/></w:r>`).join('')}</w:p>`,
      { 'comments.xml': comments(Array.from({ length: n }, (_, i) => `<w:p><w:r><w:t>Note ${i}</w:t></w:r></w:p>`)) });
    let doc: DocText | undefined;
    const t = await took(async () => { doc = (await readDocx(file)).doc; });
    expect(Object.keys(doc!.comments ?? {})).toHaveLength(n);
    expect(t).toBeLessThan(5000);
  }, 120_000);
});
