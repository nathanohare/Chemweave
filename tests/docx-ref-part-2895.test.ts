// @vitest-environment jsdom
//
// A Word cross-reference to part of a line whose rest a field shows (coordinators #2895). The files are written here by hand from the names
// of ECMA-376 Part 1, not made in Word.
import { expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx';
const u8 = (s: string) => new Uint8Array(strToU8(s));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const wordFile = (body: string): Uint8Array => zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
  '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
});
const t = (s: string) => `<w:r>${s.split('\t').map((x) => `<w:t xml:space="preserve">${x}</w:t>`).join('<w:tab/>')}</w:r>`;
const fld = (i: string, s: string) => `<w:fldSimple w:instr=" ${i} ">${t(s)}</w:fldSimple>`;
const bm = (s: string) => `<w:bookmarkStart w:id="1" w:name="Mark"/>${s}<w:bookmarkEnd w:id="1"/>`;
/** What the reference shows is kept: as text, or as a field showing the whole line. */
const kept = async (line: string, says: string): Promise<string> => {
  const { doc } = await readDocx(wordFile(`<w:p>${line}</w:p><w:p>${t('See ')}${fld('REF Mark \\h', says)}</w:p>`)), r = doc.runs[doc.runs.length - 1], o = r.obj === undefined ? undefined : doc.objects[r.obj];
  return o ? `${o.kind} ${o.kind === 'field' ? o.code : ''}` : r.text.split('\n').pop()!;
};
const FIELDS: [string, string][] = [['SEQ Appendix \\* ARABIC', '1'], ['STYLEREF 1', '1'], ['DOCPROPERTY Version', '1'], ['TITLE', 'Notes'], ['AUTHOR', 'Researcher'], ['REF Other', '1'], ['PAGE', '1']];

it('a cross-reference to the words before a field of a line keeps those words, and does not take the whole line', async () => {
  for (const [code, shows] of FIELDS) for (const gap of ['\t', ' ']) expect(await kept(bm(t('Appendix A')) + t(gap) + fld(code, shows), 'Appendix A'), code).toBe('See Appendix A');
});
it('one to the whole line, field and all, is still a cross-reference', async () => {
  for (const [code, shows] of FIELDS.filter(([c]) => !/^(SEQ|REF)/.test(c))) expect(await kept(bm(t('Appendix A ') + fld(code, shows)), `Appendix A ${shows}`), code).toBe('field ref');
  // (a field that shows nothing is no part of what it says)
  expect(await kept(bm(t('Appendix A') + fld('DOCPROPERTY Version', '')), 'Appendix A')).toBe('field ref');
  expect(await kept(bm(t('Appendix A')), 'Appendix A')).toBe('field ref');
});
