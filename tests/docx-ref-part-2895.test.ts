// @vitest-environment jsdom
//
// A Word cross-reference to part of a line whose rest a field shows (coordinators #2895). The files are written here by hand from the names
// of ECMA-376 Part 1, not made in Word.
import { expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { readDocx } from '../src/io/docx';
const u8 = (s: string) => new Uint8Array(strToU8(s));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PR = 'http://schemas.openxmlformats.org/package/2006/relationships';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const wordFile = (body: string): Uint8Array => zipSync({
  'word/media/image1.png': PNG,
  'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="${PR}"><Relationship Id="rId5" Type="${R}image" Target="media/image1.png"/></Relationships>`),
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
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
it('nor is a picture in the line, which the reference does not show', async () => {
  const a = 'http://schemas.openxmlformats.org/drawingml/2006/', size = '<wp:extent cx="190500" cy="190500"/>', graphic = `<wp:docPr id="1" name="Picture 1"/><a:graphic xmlns:a="${a}main"><a:graphicData uri="${a}picture"><pic:pic xmlns:pic="${a}picture"><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="190500" cy="190500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
  const inline = `<w:r><w:drawing><wp:inline xmlns:wp="${a}wordprocessingDrawing">${size}${graphic}</wp:inline></w:drawing></w:r>`;
  const anchored = `<w:r><w:drawing><wp:anchor xmlns:wp="${a}wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>${size}<wp:wrapSquare wrapText="bothSides"/>${graphic}</wp:anchor></w:drawing></w:r>`;
  for (const pic of [inline, anchored]) for (const line of [bm(t('Run ') + fld('DOCPROPERTY Version', '1234') + pic), bm(pic + t('Run ') + fld('DOCPROPERTY Version', '1234')), bm(t('Run ') + pic + fld('DOCPROPERTY Version', '1234'))]) expect(await kept(line, 'Run 1234'), line.slice(0, 60)).toBe('field ref');
});
