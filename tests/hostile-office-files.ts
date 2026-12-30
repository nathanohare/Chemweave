// Office files built round one string, for the hostile-input harness (tests/hostile-input.ts), which
// hands each reader a string: here the string is the file's main part (Word's document.xml body, an
// OpenDocument's office:text, a slide's shape tree, an RTF file's text, a .doc's text) and the rest
// of a small, well-formed file is written round it. Nothing here was made by another program.
import { zipSync, strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { readOdt, zipFiles } from '../src/io/odt';
import { readRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { readDoc } from '../src/io/doc-binary';
import { Package, NS, REL } from '../src/io/ooxml';
import { makeDoc } from './doc-binary-maker';
import { readDocx as readSourceDocx } from '../src/si/ms-read';
import { readSiDocx } from '../src/si/si-import-read';

const u8 = (s: string) => new Uint8Array(strToU8(s));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

/** A Word file whose body is `body`. */
export function wordOf(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  });
}
export const docxBody = (body: string) => readDocx(wordOf(body));
/** A Word file whose header is `head`. */
export const docxHeader = (head: string) => readDocx(zipSync({
  '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
  '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}header" Target="header1.xml"/></Relationships>`),
  'word/document.xml': u8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr></w:body></w:document>`),
  'word/header1.xml': u8(`<?xml version="1.0"?><w:hdr ${W}>${head}</w:hdr>`),
}));
/** The Supporting Information readers of a Word file (a source to check, and one to import): its error, when it has one, as a refusal. */
export const siSourceDocxBody = (body: string) => { const s = readSourceDocx('example.docx', wordOf(body)); if (s.error) throw new Error(s.error); return s; };
export const siImportDocxBody = (body: string) => { const s = readSiDocx('example.docx', wordOf(body)); if (s.error) throw new Error(s.error); return s; };

const ODF = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
/** An OpenDocument text whose office:text holds `body`. */
export function odtOf(body: string): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF}><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true]]);
}
export const odtBody = (body: string) => readOdt(odtOf(body));
/** An OpenDocument text whose header is `head`. */
export const odtHeader = (head: string) => readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
  ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF}><office:body><office:text><text:p>x</text:p></office:text></office:body></office:document-content>`), true],
  ['styles.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ODF}><office:automatic-styles><style:page-layout style:name="pm1"/></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header>${head}</style:header></style:master-page></office:master-styles></office:document-styles>`), true]]));

export const rtfText = (text: string) => readRtf(u8(text));

/** A .doc of one paragraph of `text` (field characters 0x13, 0x14 and 0x15 in it are fields). */
export const docText = (text: string) => readDoc(makeDoc([{ text: text.endsWith('\r') ? text : `${text}\r` }]));

const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`;
const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
/** A PowerPoint file of one slide whose shape tree holds `shapes`. */
export function slideOf(shapes: string): Uint8Array {
  const pkg = new Package();
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  pkg.relate('', REL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const sRel = pkg.relate(P, REL.slide, 'slides/slide1.xml');
  const mRel = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml');
  pkg.add('ppt/slideMasters/slideMaster1.xml', `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" hlink="hlink" folHlink="folHlink"/></p:sldMaster>`, ct('presentationml.slideMaster'));
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  pkg.add('ppt/slides/slide1.xml', `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${shapes}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
export const pptxShapes = (shapes: string) => readPptx(slideOf(shapes));
