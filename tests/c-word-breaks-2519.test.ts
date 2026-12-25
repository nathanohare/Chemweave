// @vitest-environment jsdom
//
// Coordinators #2519: tracked line breaks beside empty lines and embedded parts (w:altChunk, ECMA-376 part 1, 17.17.2.1), and a Reference
// in a header to words deleted with Track Changes. No chemistry values.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { allTexts, decideEverywhere, parseRev, revText } from '../src/document/revisions';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const SLOW = 60000;
type Text = { runs: TextRun[]; paras?: ParaStyle[] };
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z' });
const saved = (t: DocText): Promise<Uint8Array> => writeDocumentFile(t, 'a.docx', { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never);
const opened = async (b: Uint8Array): Promise<DocText> => (await readDocumentFile(b, 'a.docx')).doc;
const reopened = async (t: DocText): Promise<DocText> => opened(await saved(t));
const said = (x: Text) => rt.plainText(x.runs);
const own = (t: DocText, word = 'Two'): Text => allTexts(t).find((x) => said(x).includes(word))!;
/** This text in the document's own text, or in a cell, text box, note or header. */
const inside = (where: string, x: Text): DocText => {
  if (where === 'the text') return doc({ runs: [...x.runs, { text: '\nEnd' }], paras: [...x.paras!, {}] });
  const field = { kind: 'field', code: 'page' } as never as DocObject;
  const o = where === 'a table cell' ? { kind: 'table', table: { cols: [100], head: 0, rows: [[x]] } } : { kind: where === 'a text box' ? 'textbox' : 'note', w: 200, end: where === 'an endnote', ...x };
  return doc({ runs: [{ text: 'Start ' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], ...(where === 'a header' ? { objects: { 1: field }, hf: { ...newDocument().hf, bodies: { header: x } } as never } : { objects: { 1: o as never } }) });
};
/** A document read from a file with an embedded part, and the part. */
const withPart = async (): Promise<{ first: DocText; part: TextRun }> => {
  const files = unzipSync(await saved(doc({ runs: [{ text: 'One\nMark' }], paras: [{}, {}] })));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml'])
    .replace(/<w:p>(?:(?!<w:p>).)*Mark/s, (m) => `<w:altChunk xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdC"/>${m}`));
  files['word/part.bin'] = new Uint8Array([1, 0, 2, 0, 3]);
  files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('</Relationships>', '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="part.bin"/></Relationships>'));
  files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/(<Types[^>]*>)/, '$1<Default Extension="bin" ContentType="application/octet-stream"/>'));
  for (const name of Object.keys(files)) if (/chemweave/i.test(name)) delete files[name];
  const first = await opened(zipSync(files));
  return { first, part: first.runs.find((r) => r.obj !== undefined)! };
};

describe('moved text with empty lines in it', () => {
  it('is saved as moved, its line breaks too', async () => {
    const mv = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z', move: 'move1' });
    const b = await saved(doc({ runs: [{ text: 'One\n\n\nTwo', rev: mv('del') }, { text: ' stays\n' }, { text: 'One\n\n\nTwo', rev: mv('ins') }], paras: [{}, { soft: true }, { soft: true }, { soft: true }, {}, { soft: true }, { soft: true }, { soft: true }] }));
    const xml = strFromU8(unzipSync(b)['word/document.xml']);
    expect([xml.match(/<w:moveFrom [^>]*><w:r><w:br\/>/g)?.length, xml.match(/<w:moveTo [^>]*><w:r><w:br\/>/g)?.length, /<w:(?:ins|del) /.test(xml)]).toEqual([3, 3, false]);
    expect(said(decideEverywhere(await opened(b), true))).toBe(' stays\nOne\n\n\nTwo');
    // (a break at the edge of what moved, the text before it not moved, is an ordinary deletion)
    const edge = strFromU8(unzipSync(await saved(doc({ runs: [{ text: 'One' }, { text: '\n\nTwo', rev: mv('del') }, { text: ' stays' }], paras: [{}, { soft: true }, { soft: true }] })))['word/document.xml']);
    expect(edge.match(/<w:del [^>]*><w:r><w:br\/>/g)?.length).toBe(2);
  }, SLOW);
});

describe('a tracked line break beside an embedded part', () => {
  it.each(['the text', 'a table cell', 'a text box', 'a header'])('in %s is kept', async (where) => {
    const { first, part } = await withPart(), id = 7;
    const held = inside(where, { runs: [{ text: 'One' }, { ...part, obj: id }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, { text: '\n', rev: rev('del') }, { text: 'Three' }], paras: [{}, { soft: true }, {}] });
    const back = await reopened({ ...held, objects: { ...held.objects, [id]: first.objects[part.obj!] }, kept: first.kept });
    expect(own(back).runs.filter((r) => r.rev && r.text.includes('\n')).map((r) => parseRev(r.rev)?.kind)).toEqual(['ins', 'del']);
    // (the lines beside one that ends the paragraph, or stands before it, stay lines)
    for (const line of [[{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, { ...part, obj: id }], [{ ...part, obj: id }, { text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }]]) {
      const one = inside(where, { runs: line, paras: [{}, { soft: true }] }), again = own(await reopened({ ...one, objects: { ...one.objects, [id]: first.objects[part.obj!] }, kept: first.kept }));
      const breaks = again.runs.map((r) => r.text).join('').split('\n'), p = breaks.findIndex((x) => x.includes('Two'));
      expect([breaks[p - 1], again.paras?.[p]?.soft, again.runs.some((r) => r.text === '\n' && parseRev(r.rev)?.kind === 'ins')]).toEqual(['One', true, true]);
    }
  }, SLOW);
});

describe('a Reference in a header to words deleted while tracking', () => {
  it('leaves them out in the file, as on the page', async () => {
    const t = doc({ runs: [{ text: 'Kept ' }, { text: 'cut', rev: rev('del') }], paras: [{ marks: ['Here'] }],
      objects: { 1: { kind: 'field', code: 'ref', target: 'Here' } as never as DocObject }, hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'See ' }, objectRun(1, {})], paras: [{}] } } } as never });
    const gone = () => (r: TextRun) => parseRev(r.rev)?.kind === 'del', deps = { picture: async () => null as never, svgToPng: async () => new Uint8Array(), gone } as never;
    const zip = unzipSync(await writeDocumentFile(t, 'a.docx', deps)), head = Object.keys(zip).filter((n) => /header\d*\.xml$/.test(n)).map((n) => strFromU8(zip[n])).join('');
    expect(head).toContain('Kept');
    expect(head).not.toContain('cut');
    const rtf = new TextDecoder('latin1').decode(await writeDocumentFile(t, 'a.rtf', deps)), at = rtf.indexOf('\\header');
    expect(rtf.slice(at, rtf.indexOf('Kept', at) + 40)).not.toContain('cut');
  }, SLOW);
});
