// @vitest-environment jsdom
//
// Word, RTF and OpenDocument files: small leftovers of 23 December 2026. Files are built here: WordprocessingML as
// ECMA-376 part 1 (5th edition), control words as Rich Text Format 1.9.1, attributes as OpenDocument 1.3 part 3
// describe them. (no source needed: the values are the test files' own text)

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import { tableToText, textToTable } from '../src/document/table-convert';
import { listsPart } from '../src/document/index-toa';
import { cmtIds } from '../src/document/comments';
import * as rt from '../src/richtext';
import type { BorderLine, ParaStyle, TextRun } from '../src/model';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
type Part = { id: string; path: string; type: string; data: string | Uint8Array };
function wordFile(body: string, parts: Part[] = []): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="txt" ContentType="text/plain"/><Default Extension="bin" ContentType="application/octet-stream"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${parts.map((p) => `<Relationship Id="${p.id}" Type="${REL}/${p.type}" Target="${p.path.replace(/^word\//, '')}"/>`).join('')}</Relationships>`),
  };
  for (const p of parts) files[p.path] = typeof p.data === 'string' ? u8(p.data) : p.data;
  return new Uint8Array(zipSync(files));
}
const T = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const P = (inner: string) => `<w:p>${inner}</w:p>`;
const begin = (instr: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>`;
const END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
const fld = (instr: string, result: string) => begin(instr) + result + END;
/** The text with each field's shown text in its place. */
const shownText = (d: DocText) => { const s = fieldTexts(d); return d.runs.map((r) => (r.obj === undefined ? r.text : s.get(r.obj) ?? '\ufffc')).join(''); };
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const docXml = async (d: DocText, more: Partial<DocxDeps> = {}) => strFromU8(unzipSync(await writeDocx(d, { ...deps, ...more }))['word/document.xml']);

const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0)));
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const doc = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });

const ONS = 'office style text table drawing:draw xsl-fo-compatible:fo svg-compatible:svg'.split(' ').map((k) => { const [n, p] = k.split(':'); return `xmlns:${p ?? n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`; }).join(' ');
function odt(body: string, auto = ''): Uint8Array {
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ONS}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
    ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ONS}><office:styles/></office:document-styles>`), true],
  ]);
}


const line = (style: BorderLine['style'], w: number, color: string): BorderLine => ({ style, w, color });
const body = (d: DocText) => rt.plainText(d.runs).split('\n');

describe('paragraph lines and shading in .rtf files', () => {
  it('are saved and opened again', async () => {
    const border = { top: line('single', 1, '#ff0000'), bottom: line('double', 0.75, '#0000ff'), left: line('dotted', 0.5, '#000000'), right: line('dashed', 1.5, '#008000'), between: line('single', 0.5, '#000000') };
    const d = readRtf(await writeRtf(doc([{ text: 'Boxed\nPlain' }], [{ border, shade: '#ffff00' }, {}]))).doc;
    expect(d.paras[0].border).toEqual(border);
    expect(d.paras[0].shade).toBe('#ffff00');
    expect(d.paras[1].border).toBeUndefined();
    expect(d.paras[1].shade).toBeUndefined();
  });
  it('are read as another program writes them: a box, a thick line and a pattern', () => {
    const d = rtf('{\\rtf1\\ansi{\\colortbl;\\red255\\green0\\blue0;}\\pard\\box\\brdrs\\brdrw20\\brsp20\\brdrcf1 One\\par\\pard\\brdrb\\brdrth\\brdrw15\\brsp20 Two\\par\\pard\\shading5000\\cfpat1 Three\\par\\pard\\brdrt\\brdrnone Four\\par}').doc;
    const red = line('single', 1, '#ff0000');
    expect(d.paras.slice(0, 4).map((p) => p.border)).toEqual([{ top: red, left: red, bottom: red, right: red }, { bottom: line('single', 1.5, '#000000') }, undefined, undefined]);
    // (half red over white)
    expect(d.paras[2].shade).toBe('#ff8080');
  });
  it('of a group end with it', () => {
    const d = rtf('{\\rtf1\\ansi{\\pard\\brdrb\\brdrs\\brdrw10 One\\par}Two\\par}').doc;
    expect(d.paras.map((p) => !!p.border).slice(0, 2)).toEqual([true, false]);
  });
});

describe('kinds of underline', () => {
  const kinds = ['double', 'thick', 'words', 'dotted', 'dottedHeavy', 'dash', 'dashedHeavy', 'dashLong', 'dashLongHeavy', 'dotDash', 'dashDotHeavy', 'dotDotDash', 'dashDotDotHeavy', 'wave', 'wavyHeavy', 'wavyDouble'];
  const text = () => doc([...kinds.map((ukind) => ({ text: `${ukind} `, underline: true, ukind, ucolor: '#ff0000' })), { text: 'single', underline: true }], [{}]);
  const of = (d: DocText) => d.runs.filter((r) => r.text.trim()).map((r) => [r.text.trim(), r.underline, r.ukind, r.ucolor]);
  const want = [...kinds.map((k) => [k, true, k, '#ff0000']), ['single', true, undefined, undefined]];
  it('are kept in an .rtf file', async () => {
    expect(of(readRtf(await writeRtf(text())).doc)).toEqual(want);
    // (\\uldb0 ends it, as \\ul0 does)
    expect(rtf('{\\rtf1\\ansi{\\uldb a}{\\uldb\\uldb0 b}\\par}').doc.runs.map((r) => [r.text, r.ukind])).toEqual([['a', 'double'], ['b', undefined]]);
  });
  it('are kept in an .odt file', async () => {
    const d = (await readOdt(await writeOdt(text()))).doc;
    expect(of(d)).toEqual(want);
    // (nothing of ODF's own names is left on the text)
    expect(new Set(d.runs.flatMap((r) => Object.keys(r).filter((k) => /^u[A-Z]/.test(k))))).toEqual(new Set());
  });
  it('are put together from the styles of an .odt file, each setting its own', async () => {
    const style = (n: string, props: string, more = '') => `<style:style style:name="${n}" style:family="text"${more}><style:text-properties ${props}/></style:style>`;
    const auto = style('A', 'style:text-underline-style="solid" style:text-underline-type="double" style:text-underline-color="#ff0000"') + style('B', 'style:text-underline-color="#0000ff"') + style('C', 'style:text-underline-style="dotted" style:text-underline-type="double"');
    const d = (await readOdt(odt('<text:p><text:span text:style-name="A">one<text:span text:style-name="B">two</text:span></text:span><text:span text:style-name="C">three</text:span></text:p>', auto))).doc;
    expect(of(d)).toEqual([['one', true, 'double', '#ff0000'], ['two', true, 'double', '#0000ff'], ['three', true, 'dotted', undefined]]);
  });
});

describe('a note mark of more than 10 characters', () => {
  it('goes from the start of the note whole', async () => {
    const notes = `<?xml version="1.0"?><w:footnotes ${NSS}><w:footnote w:id="2">${P(T('corresponding', '<w:vertAlign w:val="superscript"/>') + T(' Isolated.'))}</w:footnote></w:footnotes>`;
    const word = await readDocx(wordFile(P(T('Yield') + '<w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>corresponding</w:t></w:r>'), [{ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: notes }]));
    const rich = rtf('{\\rtf1\\ansi Yield{\\super corresponding}{\\footnote{\\super corresponding} Isolated.}\\par}');
    for (const d of [word.doc, rich.doc]) {
      const [n] = objs(d, 'note');
      expect(rt.plainText(n.runs)).toBe('Isolated.');
      expect(n.mark).toBe('correspond');
    }
    // (with a space round it)
    const spaced = await readDocx(wordFile(P(T('Yield') + '<w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t xml:space="preserve"> corresponding </w:t></w:r>'), [{ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: notes }]));
    expect(rt.plainText(objs(spaced.doc, 'note')[0].runs)).toBe('Isolated.');
  });
});

describe('a SYMBOL field whose result is hidden', () => {
  it('shows nothing, from a .docx', async () => {
    const V = '<w:vanish/>';
    for (const hidden of [`<w:r><w:rPr>${V}</w:rPr><w:sym w:font="Times New Roman" w:char="00A9"/></w:r>`, T(' ') + T('c', V), T('c', V), `<w:r><w:rPr>${V}</w:rPr><w:tab/></w:r>`]) {
      const { doc: d } = await readDocx(wordFile(P(T('x') + fld('SYMBOL 169', hidden) + T('y'))));
      expect(shownText(d).replace(' ', '')).toBe('xy');
      // (and when saved and opened again)
      expect(shownText((await readDocx(await writeDocx(d, deps))).doc).replace(' ', '')).toBe('xy');
    }
    // (one with no result still shows its sign)
    expect(shownText((await readDocx(wordFile(P(T('x') + fld('SYMBOL 169', '') + T('y'))))).doc)).toBe('x©y');
  });
  it('shows nothing, from an .rtf', () => {
    for (const hidden of ["{\\v \\'a9}", '{\\v  }', ' {\\v c}', '{\\field{\\*\\fldinst SYMBOL 174}{\\fldrslt {\\v c}}}']) {
      expect(shownText(rtf(`{\\rtf1\\ansi x{\\field{\\*\\fldinst SYMBOL 169}{\\fldrslt ${hidden}}}y\\par}`).doc).replace(' ', '').trim()).toBe('xy');
    }
  });
});

describe('an INDEX field with a switch\'s letters in a quoted separator', () => {
  it('stays an index', async () => {
    const list = P(fld('INDEX \\e &quot; \\f &quot;', T('Aldol, 1')));
    expect(objs((await readDocx(wordFile(list))).doc, 'index')).toHaveLength(1);
    expect(objs(rtf('{\\rtf1\\ansi\\pard Text{\\xe Aldol}\\par\\pard{\\field{\\*\\fldinst INDEX \\\\e " \\\\f "}{\\fldrslt Aldol, 1}}\\par}').doc, 'index')).toHaveLength(1);
  });
  it('is one of some entries only with the switch itself', () => {
    expect(['INDEX \\f "a"', 'INDEX \\f"a"', 'INDEX \\B place', 'INDEX \\p a--m', 'TOA \\b place', 'INDEX \\h"A"\\f "a"', 'INDEX \\c2\\f a', 'TOA \\c "1"\\b x'].map((x) => [x, listsPart(x)]).filter(([, v]) => !v)).toEqual([]);
    expect(['INDEX \\e " \\f "', 'INDEX \\e" \\f "', 'INDEX \\h "A"', 'TOA \\p', 'TOA \\c 1 \\f'].map(listsPart)).toEqual([false, false, false, false, false]);
  });
});

describe('a page break before an embedded part joined to the line before it', () => {
  const part = (id: string) => ({ id, path: `word/${id}.bin`, type: 'aFChunk', data: new Uint8Array([1, 0, 2, 0, 3]) });
  const chunk = (id: string) => `<w:altChunk r:id="${id}"/>`;
  it.each(['pageBreak', 'colBreak'] as const)('is saved and opened again (%s)', async (brk) => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${P(T('After'))}`, [part('rIdC')]));
    const n = body(d).length, p = d.paras.length > n ? -1 : body(d).findIndex((t, i) => i > 0 && t !== 'After');
    d.paras[p] = { ...d.paras[p], soft: true, [brk]: true };
    const back = (await readDocx(await writeDocx(d, deps))).doc;
    expect(body(back)).toEqual(body(d));
    expect(back.paras.map((x) => !!x[brk])).toEqual(d.paras.map((x) => !!x[brk]));
  });
  it('comes between two parts when it is the second one\'s, and the text after them stays after them', async () => {
    const { doc: d } = await readDocx(wordFile(`${P(T('Before'))}${chunk('rIdC')}${chunk('rIdD')}${P(T('After'))}`, [part('rIdC'), part('rIdD')]));
    expect(d.paras).toHaveLength(4);
    d.paras = d.paras.map((x, i) => ({ ...x, ...(i ? { soft: true } : {}), ...(i === 2 ? { pageBreak: true } : {}) }));
    const xml = await docXml(d);
    const at = ['Before', '<w:altChunk', 'w:type="page"', '<w:altChunk', 'After'].reduce<number[]>((got, x) => [...got, xml.indexOf(x, (got.at(-1) ?? -1) + 1)], []);
    expect(at.every((v, i) => v > (at[i - 1] ?? -1))).toBe(true);
  });
});

describe('a comment begun in a text box', () => {
  const NS2 = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:schemas-microsoft-com:vml"';
  const START = '<w:commentRangeStart w:id="0"/>', STOP = '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>';
  const box = (inner: string, fallback: string) => `<w:r><mc:AlternateContent ${NS2}><mc:Choice Requires="wps"><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><wp:docPr id="1" name="Text Box 1"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="635000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${P(inner)}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape style="width:100pt;height:50pt"><v:textbox><w:txbxContent>${P(fallback)}</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
  const comments = { id: 'rIdM', path: 'word/comments.xml', type: 'comments', data: `<?xml version="1.0"?><w:comments ${NSS}><w:comment w:id="0" w:author="Researcher">${P(T('Check'))}</w:comment></w:comments>` };
  const marked = async (xml: string) => (await readDocx(wordFile(xml, [comments]))).doc.runs.filter((r) => r.obj === undefined && cmtIds(r.cmt).length).map((r) => r.text).join('').trim();
  it('stops at the box when only the box\'s old copy, or the text before it, ends it', async () => {
    expect(await marked(P(T('Text') + box(START + T('In the box'), START + T('In the box') + STOP) + T(' after')) + P(T('Next')))).toBe('');
    expect(await marked(P(T('Text') + '<w:commentRangeEnd w:id="0"/>' + box(START + T('In the box'), T('In the box')) + T(' after')) + P(T('Next')))).toBe('');
  });
  it('goes on to an end in a choice\'s older copy only when that copy is the one read', async () => {
    const pick = (requires: string, choice: string, fallback: string) => `<mc:AlternateContent ${NS2}><mc:Choice Requires="${requires}">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
    const end = '<w:commentRangeEnd w:id="0"/>', start = box(START + T('In the box'), T('In the box'));
    expect(await marked(P(T('Text') + start + T('mid') + pick('w99', '', end) + T(' on')) + P(T('Next')))).toBe('mid');
    expect(await marked(P(T('Text') + start + T('mid') + pick('w99', end, '') + T(' on')) + P(T('Next')))).toBe('');
  });
  it('goes on to its end after the box', async () => {
    expect(await marked(P(T('Text') + box(START + T('In the box'), T('In the box')) + T(' after') + STOP) + P(T('Next')))).toBe('after');
  });
});

describe('a table style with the default table style\'s id', () => {
  it('is not based on itself', async () => {
    const styles = `<?xml version="1.0"?><w:styles ${NSS}><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="FF0000"/></w:tblBorders></w:tblPr></w:style></w:styles>`;
    const { doc: d } = await readDocx(wordFile(`<w:tbl><w:tblPr><w:tblStyle w:val="TableNormal"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>${P(T('a'))}</w:tc></w:tr></w:tbl>${P(T('End'))}`, [{ id: 'rIdS', path: 'word/styles.xml', type: 'styles', data: styles }]));
    const xml = strFromU8(unzipSync(await writeDocx(d, deps))['word/styles.xml']);
    const style = xml.slice(xml.indexOf('w:styleId="TableNormal"')).split('</w:style>')[0];
    expect(style).toContain('FF0000');
    expect(style).not.toContain('w:basedOn');
  });
});

describe('Convert Text to Table', () => {
  it('puts a comment on any part of the text on the table', () => {
    const t = doc([{ text: 'Entry\tYield is ' }, { text: '87%', cmt: '3' }, { text: '\nAfter' }], [{}, {}]);
    const { t: got, id } = textToTable(t, 0, 0, { sep: 'tab', width: 400 });
    expect(got.runs.filter((r) => r.obj === id).map((r) => r.cmt)).toEqual(['3']);
    expect(got.runs.filter((r) => r.obj === undefined && r.cmt)).toEqual([]);
    // (back to text, one on the table only, as a file gives it, is on the text)
    const o = got.objects[id];
    if (o.kind === 'table') for (const c of o.table.rows.flat()) c.runs = c.runs.map(({ cmt: _c, ...x }) => x);
    const text = tableToText(got, id, 'tab')!;
    expect(rt.plainText(text.t.runs.filter((r) => cmtIds(r.cmt).includes(3)))).toBe('Entry\tYield is 87%');
  });
});
