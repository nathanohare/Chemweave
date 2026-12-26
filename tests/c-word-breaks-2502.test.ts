// @vitest-environment jsdom
//
// Coordinators #2502: line breaks (Shift+Enter) added or deleted with Track Changes on, in Word files (w:br inside w:ins or w:del,
// ECMA-376 part 1, 17.3.3.1 and 17.13.5). No chemistry values.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { allTexts, decideEverywhere, revText } from '../src/document/revisions';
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
/** Each paragraph's words, one after a line break marked with a |. */
const shape = (t: DocText): string => { const x = own(t); return said(x).split('\n').map((s, i) => (i ? (x.paras?.[i]?.soft ? ' | ' : ' / ') : '') + s).join(''); };
/** This text in the document's own text, or in a cell, text box, note or header. */
const inside = (where: string, x: Text): DocText => {
  if (where === 'the text') return doc({ runs: [...x.runs, { text: '\nEnd' }], paras: [...x.paras!, {}] });
  const field = { kind: 'field', code: 'page' } as never as DocObject;
  const o = where === 'a table cell' ? { kind: 'table', table: { cols: [100], head: 0, rows: [[x]] } } : { kind: where === 'a text box' ? 'textbox' : 'note', w: 200, end: where === 'an endnote', ...x };
  return doc({ runs: [{ text: 'Start ' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], ...(where === 'a header' ? { objects: { 1: field }, hf: { ...newDocument().hf, bodies: { header: x } } as never } : { objects: { 1: o as never } }) });
};
const PLACES = ['the text', 'a table cell', 'a text box', 'a footnote', 'an endnote', 'a header'];

describe('a line break added or deleted with Track Changes on in a Word file', () => {
  it.each(PLACES)('in %s is still a line break with its change', async (where) => {
    const back = await reopened(inside(where, { runs: [{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, { text: '\n', rev: rev('del') }, { text: 'Three\nFour' }], paras: [{}, { soft: true }, { soft: true }, { soft: true }] }));
    const end = where === 'the text' ? ' / End' : '';
    expect(shape(back)).toBe('One | Two | Three | Four' + end);
    expect(shape(decideEverywhere(back, true))).toBe('One | TwoThree | Four' + end);
    expect(shape(decideEverywhere(back, false))).toBe('OneTwo | Three | Four' + end);
  }, SLOW);

  it.each(PLACES)('in %s is told apart from the paragraph end after it', async (where) => {
    const back = await reopened(inside(where, { runs: [{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, { text: '\n', rev: rev('del') }, { text: 'Three' }], paras: [{}, { soft: true }, {}] }));
    const end = where === 'the text' ? ' / End' : '';
    expect(shape(back)).toBe('One | Two / Three' + end);
    expect(shape(decideEverywhere(back, true))).toBe('One | TwoThree' + end);
    expect(shape(decideEverywhere(back, false))).toBe('OneTwo / Three' + end);
  }, SLOW);

  it('is kept from a file Word wrote', async () => {
    const files = unzipSync(await saved(doc({ runs: [{ text: 'OneTwo' }], paras: [{}] })));
    const xml = strFromU8(files['word/document.xml']), br = '<w:del w:id="901" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:br/></w:r></w:del>';
    expect(xml).toContain('OneTwo</w:t></w:r>');
    files['word/document.xml'] = strToU8(xml.replace('OneTwo</w:t></w:r>', `One</w:t></w:r>${br}<w:r><w:t>Two</w:t></w:r>`));
    for (const name of Object.keys(files)) if (/chemweave/i.test(name)) delete files[name];
    const back = await opened(zipSync(files));
    expect(shape(back)).toBe('One | Two');
    expect([shape(decideEverywhere(back, true)), shape(decideEverywhere(back, false))]).toEqual(['OneTwo', 'One | Two']);
  }, SLOW);

  it('is kept from a file Word wrote in a table cell', async () => {
    const files = unzipSync(await saved(inside('a table cell', { runs: [{ text: 'OneTwo' }], paras: [{}] })));
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('OneTwo</w:t></w:r>', `One</w:t></w:r><w:ins w:id="901" w:author="Researcher"><w:r><w:br/></w:r></w:ins><w:r><w:t>Two</w:t></w:r>`));
    for (const name of Object.keys(files)) if (/chemweave/i.test(name)) delete files[name];
    const back = await opened(zipSync(files));
    expect([shape(back), shape(decideEverywhere(back, false))]).toEqual(['One | Two', 'OneTwo']);
  }, SLOW);

  it('stays one in a file with an embedded part, and beside the part', async () => {
    const files = unzipSync(await saved(doc({ runs: [{ text: 'OneTwo\nMark' }], paras: [{}, {}] })));
    const ins = '<w:ins w:id="901" w:author="Researcher"><w:r><w:br/></w:r></w:ins>';
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('OneTwo</w:t></w:r>', `One</w:t></w:r>${ins}<w:r><w:t>Two</w:t></w:r>`)
      .replace(/<w:p>(?:(?!<w:p>).)*Mark/s, (m) => `<w:altChunk xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdC"/>${m}`));
    files['word/part.bin'] = new Uint8Array([1, 0, 2, 0, 3]);
    files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('</Relationships>', '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="part.bin"/></Relationships>'));
    files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/(<Types[^>]*>)/, '$1<Default Extension="bin" ContentType="application/octet-stream"/>'));
    for (const name of Object.keys(files)) if (/chemweave/i.test(name)) delete files[name];
    const first = await opened(zipSync(files)), part = first.runs.find((r) => r.obj !== undefined)!;
    expect(first.kept?.chunks).toBeTruthy();
    const back = await reopened(first);
    expect(shape(back)).toMatch(/^One \| Two \//);
    expect(shape(decideEverywhere(back, false))).toMatch(/^OneTwo \//);
    // (the part's own line: a paragraph whose change is kept)
    const beside = await reopened({ ...first, runs: [{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, part, { text: '\n' }, { text: 'Three' }], paras: [{}, { soft: true }, {}] });
    expect(said(decideEverywhere(beside, false))).toMatch(/^OneTwo/);
  }, SLOW);

  it('changes no paragraph end beside a drawing with only a table in it', async () => {
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'x' }] }]] };
    const drawing = { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 100, y2: 20, table }] } } as never as DocObject;
    const xml = strFromU8(unzipSync(await saved(doc({ runs: [{ text: 'One\nTwo ' }, objectRun(1, {}), { text: '\n', rev: rev('del') }, { text: 'Three' }], paras: [{}, { soft: true }, {}], objects: { 1: drawing } })))['word/document.xml']);
    // (the deleted paragraph end is the one of the Word paragraph both lines are in)
    const paras = xml.split('</w:p>').filter((p) => /<w:t[ >]/.test(p));
    expect(paras.map((p) => [/<w:pPr>.*<w:del .*<\/w:pPr>/.test(p), /One/.test(p), /Two/.test(p), /Three/.test(p)])).toEqual([[true, true, true, false], [false, false, false, true]]);
  }, SLOW);

  it('is moved with the text round it', async () => {
    const mv = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z', move: 'move1' });
    const b = await saved(doc({ runs: [{ text: 'One\nTwo', rev: mv('del') }, { text: ' stays\n' }, { text: 'One\nTwo', rev: mv('ins') }], paras: [{}, { soft: true }, {}, { soft: true }] }));
    const xml = strFromU8(unzipSync(b)['word/document.xml']);
    expect([/<w:moveFrom [^>]*><w:r><w:br\/>/.test(xml), /<w:moveTo [^>]*><w:r><w:br\/>/.test(xml), /<w:(?:ins|del) /.test(xml)]).toEqual([true, true, false]);
    expect(said(decideEverywhere(await opened(b), true))).toBe(' stays\nOne\nTwo');
  }, SLOW);

  it('is a page break with its change where the line starts a page', async () => {
    const back = await reopened(doc({ runs: [{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }], paras: [{}, { soft: true, pageBreak: true }] }));
    expect([shape(back), !!back.paras[1].pageBreak]).toEqual(['One | Two', true]);
    expect(shape(decideEverywhere(back, false))).toBe('OneTwo');
  }, SLOW);
});
