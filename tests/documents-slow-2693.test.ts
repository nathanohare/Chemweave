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
import { OBJECT_CHAR, fieldTexts, type DocText } from '../src/document/document';
import { captionLine } from '../src/ui/doc-insert-ui';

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

  it('1,500 captions after 300,000 letters in one paragraph, with a reference to each, are read in step with their number', async () => {
    const n = 1500;
    const field = (code: string, shows: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shows}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const each = (one: (i: number) => string) => Array.from({ length: n }, (_, i) => one(i)).join('');
    const file = docx(`<w:p><w:r><w:t>${'a'.repeat(300_000)}</w:t></w:r>${each((i) => `<w:bookmarkStart w:id="${i}" w:name="_Ref${i}"/>${field('SEQ Figure \\* ARABIC', String(i + 1))}<w:bookmarkEnd w:id="${i}"/>`)}</w:p><w:p>${each((i) => field(`REF _Ref${i} \\h`, ''))}</w:p>`);
    let doc: DocText | undefined;
    const t = await took(async () => { doc = (await readDocx(file)).doc; });
    expect(Object.values(doc!.objects).filter((o) => o.kind === 'seq')).toHaveLength(n);
    // (each still one, with the whole label)
    const refs = Object.entries(doc!.objects).filter(([, o]) => o.kind === 'ref').map(([id]) => Number(id));
    expect(refs).toHaveLength(n);
    expect(fieldTexts(doc!).get(refs[0])).toBe(`${'a'.repeat(300_000)}1`);
    expect(t).toBeLessThan(6000);
  }, 120_000);

  it('a reference shows its caption’s text up to its number, with the other numbers and the fields in it', () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj });
    const objects = { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 2 }, 4: { kind: 'ref', target: 1 }, 5: { kind: 'form', type: 'text', value: 'S' }, 6: { kind: 'seq', name: 'Figure' }, 7: { kind: 'ref', target: 6 } };
    const shown = fieldTexts({ runs: [{ text: 'Before\nFigure ' }, o(1), { text: ' and ' }, { text: 'Figure ', bold: true }, o(2), { text: '. After\n' }, o(3), { text: ', ' }, o(4), { text: '\n' }, o(5), { text: ' see ' }, o(4), { text: ' Figure ' }, o(6), { text: '\n' }, o(7)], objects } as never);
    expect([3, 4, 7].map((id) => shown.get(id))).toEqual(['Figure 1 and Figure 2', 'Figure 1', `${shown.get(5)} see Figure 1 Figure 3`]);
  });

  it('the Cross-reference list reads no more of a long caption than it shows', () => {
    const text = 'a'.repeat(300_000), at = performance.now();
    for (let i = 0; i < 4000; i++) expect(captionLine(text, 0, text.length, () => undefined, 70).length).toBe(71);
    expect(performance.now() - at).toBeLessThan(3000);
    expect(captionLine(`Figure ${OBJECT_CHAR}. Aspirin`, 0, 17, () => '12', 70)).toBe('Figure 12. Aspirin');
  }, 120_000);

  it.each(['a', '\u00ff', '\u4e00'])('4,000 references to a caption with a reference in it and 300,000 of %s after it are read in step with their number', (letter) => {
    const n = 4000, o = (obj: number) => ({ text: OBJECT_CHAR, obj }), objects: Record<number, unknown> = { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'ref', target: 1 }, 3: { kind: 'seq', name: 'Figure' } };
    const runs = [{ text: 'Figure ' }, o(1), { text: '\nSee ' }, o(2), { text: ', Figure ' }, o(3), { text: letter.repeat(300_000) }];
    for (let i = 4; i < n + 4; i++) { objects[i] = { kind: 'ref', target: 3 }; runs.push(o(i)); }
    const at = performance.now(), shown = fieldTexts({ runs, objects } as never);
    expect(shown.get(n + 3)).toBe('See Figure 1, Figure 2');
    expect(performance.now() - at).toBeLessThan(2000);
  }, 120_000);

  it('captions in one paragraph that each refer to the one before them have labels of a bounded length', () => {
    const o = (obj: number) => ({ text: OBJECT_CHAR, obj }), objects: Record<number, unknown> = {}, runs: { text: string; obj?: number }[] = [];
    const n = 24;
    for (let i = 1; i <= n; i++) {
      if (i > 1) { objects[100 + i] = { kind: 'ref', target: i - 1 }; runs.push({ text: ' after ' }, o(100 + i)); }
      objects[i] = { kind: 'seq', name: 'Figure' };
      runs.push({ text: ' Figure ' }, o(i));
    }
    objects[200] = { kind: 'ref', target: n };
    const label = fieldTexts({ runs: [...runs, { text: '\n' }, o(200)], objects } as never).get(200)!;
    expect(label.length).toBeGreaterThan(5000);
    expect(label.length).toBeLessThan(6000);
    expect(label.endsWith(` Figure ${n}`)).toBe(true);
    // (an ordinary one has all of what its references show)
    const few = fieldTexts({ runs: [{ text: 'Figure ' }, o(1), { text: ' and Figure ' }, o(2), { text: '\nFigure ' }, o(3), { text: ', from ' }, o(102), { text: ', Figure ' }, o(4), { text: '\n' }, o(200)], objects: { ...objects, 102: { kind: 'ref', target: 2 }, 200: { kind: 'ref', target: 4 } } } as never);
    expect(few.get(200)).toBe('Figure 3, from Figure 1 and Figure 2, Figure 4');
  });
});
