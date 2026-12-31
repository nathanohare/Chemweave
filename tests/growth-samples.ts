// The good files the growth check repeats the parts of (tests/growth.ts), written by hand: one or two
// of each part a reader has a loop for. Textbook chemistry only (aspirin). Add to them when a reader
// learns a new part.
import { strFromU8, unzipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { Doc } from '../src/model';
import { gluePoint } from '../src/objects';
import type { Parts } from './growth-files';

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org/';
const RELS = `xmlns="${NS}package/2006/relationships"`, RT = `${NS}officeDocument/2006/relationships/`;
const rels = (list: [string, string, string][]) => `${X}<Relationships ${RELS}>${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${RT}${type}" Target="${to}"/>`).join('')}</Relationships>`;
const types = (list: [string, string][]) => `${X}<Types xmlns="${NS}package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="svg" ContentType="image/svg+xml"/>${list.map(([p, t]) => `<Override PartName="/${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join('')}</Types>`;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="40" height="20"/></svg>';
const A = `xmlns:a="${NS}drawingml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"`;

const num = (tag: string, f: string) => `<c:${tag}><c:numRef><c:f>${f}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:${tag}>`;
const ser = (k: number) => `<c:ser><c:idx val="${k}"/><c:order val="${k}"/><c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Yield</c:v></c:pt></c:strCache></c:strRef></c:tx><c:dPt><c:idx val="0"/><c:spPr><a:solidFill><a:srgbClr val="336699"/></a:solidFill></c:spPr></c:dPt><c:dLbls><c:dLbl><c:idx val="0"/><c:showVal val="1"/></c:dLbl><c:showVal val="1"/></c:dLbls><c:trendline><c:trendlineType val="linear"/></c:trendline>${num('cat', 'Sheet1!$A$2:$A$3')}${num('val', 'Sheet1!$B$2:$B$3')}</c:ser>`;
const CHART = `${X}<c:chartSpace xmlns:c="${NS}drawingml/2006/chart" ${A}><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Title</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${ser(0)}<c:axId val="11"/><c:axId val="12"/></c:barChart><c:lineChart><c:grouping val="standard"/>${ser(1)}<c:axId val="11"/><c:axId val="13"/></c:lineChart><c:catAx><c:axId val="11"/><c:axPos val="b"/><c:crossAx val="12"/></c:catAx><c:valAx><c:axId val="12"/><c:axPos val="l"/><c:crossAx val="11"/></c:valAx><c:valAx><c:axId val="13"/><c:axPos val="r"/><c:crossAx val="11"/></c:valAx></c:plotArea><c:legend><c:legendPos val="r"/><c:legendEntry><c:idx val="1"/><c:delete val="1"/></c:legendEntry></c:legend></c:chart></c:chartSpace>`;

// Word (ECMA-376 Part 1)
const WN = `xmlns:w="${NS}wordprocessingml/2006/main" xmlns:wp="${NS}drawingml/2006/wordprocessingDrawing" xmlns:pic="${NS}drawingml/2006/picture" xmlns:c="${NS}drawingml/2006/chart" xmlns:m="${NS}officeDocument/2006/math" xmlns:mc="${NS}markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" ${A}`;
const wt = (s: string, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${s}</w:t></w:r>`;
const wp = (s: string, pr = '') => `<w:p>${pr ? `<w:pPr>${pr}</w:pPr>` : ''}${s}</w:p>`;
const fld = (code: string, shown: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${wt(shown)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const B = '<w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/>';
const wPic = '<pic:pic><pic:nvPicPr><pic:cNvPr id="4" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId1"/><a:srcRect l="10000" t="10000"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>';
const inline = (uri: string, inner: string) => `<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="4" name="p" descr="A box"/><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
const wBox = `<w:r><w:drawing><wp:anchor simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="914400" cy="457200"/><wp:wrapSquare wrapText="bothSides"/><wp:docPr id="5" name="t"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr><wps:txbx><w:txbxContent>${wp(wt('box'))}</w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
const mr = (s: string) => `<m:r><m:t>${s}</m:t></m:r>`;
/** The name a Chem4Word structure has in its part, and the key a font is stored with (here one that changes nothing). */
const GUID = '{00000001-2222-3333-4444-555555555555}', FONT_KEY = '{00000000-0000-0000-0000-000000000000}';
/** The pieces of a document, put together below in documents of a few each: opening one takes less than one of everything, and every part is tried. */
const W = {
  heading: wp(`<w:bookmarkStart w:id="1" w:name="_Ref1"/>${wt('Heading')}<w:bookmarkEnd w:id="1"/>`, '<w:pStyle w:val="Heading1"/>'),
  plain: wp(`${wt('plain ')}${wt('bold ', '<w:b/><w:color w:val="336699"/>')}${wt('2', '<w:vertAlign w:val="subscript"/>')}<w:r><w:tab/><w:br/><w:sym w:font="Symbol" w:char="F061"/></w:r><w:hyperlink w:anchor="_Ref1">${wt('link')}</w:hyperlink>`, '<w:tabs><w:tab w:val="left" w:pos="720"/><w:tab w:val="right" w:pos="1440"/></w:tabs>'),
  changes: wp(`<w:ins w:id="2" w:author="Researcher" w:date="2026-01-01T00:00:00Z">${wt('new')}</w:ins><w:del w:id="3" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>old</w:delText></w:r></w:del>`),
  notes: wp(`<w:commentRangeStart w:id="1"/>${wt('noted')}<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r><w:r><w:footnoteReference w:id="2"/></w:r><w:r><w:endnoteReference w:id="2"/></w:r>`),
  caption: wp(`<w:bookmarkStart w:id="7" w:name="_Ref7"/>${wt('Table ')}<w:fldSimple w:instr=" SEQ Table "><w:r><w:t>1</w:t></w:r></w:fldSimple>${wt(' Yields')}<w:bookmarkEnd w:id="7"/>`, '<w:pStyle w:val="Caption"/>'),
  refs: wp(`${wt('see ')}<w:fldSimple w:instr=" REF _Ref7 \\h "><w:r><w:t>Table 1</w:t></w:r></w:fldSimple>${fld('REF _Ref1 \\h', 'Heading')}${fld('PAGEREF _Ref1 \\h', '1')}${fld('PAGE', '1')}${fld('TOC \\o "1-3"', 'Heading 1')}${fld('XE "aspirin"', '')}${fld('INDEX \\c "2"', 'aspirin, 1')}`),
  item: wp(wt('item'), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'),
  table: `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${B}<w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:tcBorders>${B}</w:tcBorders></w:tcPr>${wp(wt('head'))}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr>${wp(`<w:bookmarkStart w:id="8" w:name="_Ref8"/><w:bookmarkEnd w:id="8"/>${wt('tall ')}${wt('cell', '<w:b/>')}`)}</w:tc><w:tc>${wp(wt('b'))}</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr>${wp('')}</w:tc><w:tc>${wp(wt('c'))}</w:tc></w:tr></w:tbl>`,
  picture: wp(inline(`${NS}drawingml/2006/picture`, wPic)),
  chart: wp(inline(`${NS}drawingml/2006/chart`, '<c:chart r:id="rId2"/>')),
  box: wp(wBox),
  math: wp(`<m:oMathPara><m:oMath>${mr('x')}<m:f><m:num>${mr('1')}</m:num><m:den>${mr('2')}</m:den></m:f><m:sSup><m:e>${mr('y')}</m:e><m:sup>${mr('2')}</m:sup></m:sSup><m:d><m:e>${mr('z')}</m:e></m:d><m:m><m:mr><m:e>${mr('a')}</m:e><m:e>${mr('b')}</m:e></m:mr></m:m></m:oMath></m:oMathPara>`),
  control: `<w:sdt><w:sdtPr><w:id w:val="9"/><w:dropDownList><w:listItem w:displayText="One" w:value="1"/></w:dropDownList></w:sdtPr><w:sdtContent>${wp(wt('One'))}</w:sdtContent></w:sdt>`,
  cjk: wp(`<w:r><w:ruby><w:rt>${wt('kan')}</w:rt><w:rubyBase>${wt('漢')}</w:rubyBase></w:ruby></w:r>${wt('中文文字')}`, '<w:jc w:val="both"/><w:sectPr><w:headerReference w:type="default" r:id="rId3"/><w:pgSz w:w="12240" w:h="15840"/><w:cols w:num="2"/></w:sectPr>'),
  chunk: '<w:altChunk r:id="rId4"/>',
  inner: '<w:altChunk r:id="rId10"/>',
  formula: wp(`${wt('CH', '<w:rStyle w:val="ChemFormula"/>')}${wt('3', '<w:rStyle w:val="ChemFormula"/><w:vertAlign w:val="subscript"/>')}`),
  symbol: wp(`${fld('SYMBOL 97', '')}${fld('EQ \\o(a,b)', '')}`),
  numbered: wp(`<w:bookmarkStart w:id="20" w:name="_Ref20"/>${wt('Scheme ')}${fld('SEQ Scheme', '1')}<w:bookmarkEnd w:id="20"/>${fld('REF _Ref20 \\h', 'Scheme 1')}`),
  cml: `<w:p><w:sdt><w:sdtPr><w:alias w:val="Chemistry"/><w:tag w:val="${GUID}"/></w:sdtPr><w:sdtContent><w:r><w:pict/></w:r></w:sdtContent></w:sdt></w:p>`,
};
/** Its other parts, by their paths in word/: the id and kind of each one's relationship, and its text. */
const W_PARTS: Record<string, [id: string, kind: string, text: string]> = {
  'media/a.svg': ['rId1', 'image', SVG],
  'charts/chart1.xml': ['rId2', 'chart', CHART],
  'header1.xml': ['rId3', 'header', `${X}<w:hdr ${WN}>${wp(`${wt('head ')}${fld('PAGE', '1')}`)}</w:hdr>`],
  'a.html': ['rId4', 'aFChunk', '<html><body><p>one <b>two</b></p><ul><li>three</li></ul></body></html>'],
  'b.docx': ['rId10', 'aFChunk', `<w:document ${WN}><w:body>${wp(wt('embedded'))}</w:body></w:document>`],
  'fontTable.xml': ['rId11', 'fontTable', `${X}<w:fonts ${WN}><w:font w:name="Example Font"><w:embedRegular r:id="rId1" w:fontKey="${FONT_KEY}"/></w:font></w:fonts>`],
  // (the start of a TrueType font that has no tables)
  'fonts/a.odttf': ['rId12', 'font', `\0\x01${'\0'.repeat(62)}`],
  '../customXml/item1.xml': ['rId13', 'customXml', `${X}<cml:cml xmlns:cml="http://www.xml-cml.org/schema"><cml:customXmlPartGuid>${GUID}</cml:customXmlPartGuid><cml:molecule id="m1"><cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="O" x2="1" y2="0"/></cml:atomArray><cml:bondArray><cml:bond atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule></cml:cml>`],
  'styles.xml': ['rId5', 'styles', `${X}<w:styles ${WN}><w:docDefaults/><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/></w:style></w:styles>`],
  'numbering.xml': ['rId6', 'numbering', `${X}<w:numbering ${WN}><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>`],
  'footnotes.xml': ['rId7', 'footnotes', `${X}<w:footnotes ${WN}><w:footnote w:id="2">${wp(wt('a note'))}</w:footnote></w:footnotes>`],
  'endnotes.xml': ['rId8', 'endnotes', `${X}<w:endnotes ${WN}><w:endnote w:id="2">${wp(wt('an end note'))}</w:endnote></w:endnotes>`],
  'comments.xml': ['rId9', 'comments', `${X}<w:comments ${WN}><w:comment w:id="1" w:author="Researcher" w:date="2026-01-01T00:00:00Z">${wp(wt('a comment'))}</w:comment></w:comments>`],
};
const docx = (pieces: (keyof typeof W)[], parts: string[]): Parts => ({
  '[Content_Types].xml': types([['word/document.xml', 'wordprocessingml.document.main']]).replace('<Override', '<Default Extension="html" ContentType="text/html"/><Default Extension="docx" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document"/><Override'),
  '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
  'word/_rels/document.xml.rels': rels(parts.map((p) => [W_PARTS[p][0], W_PARTS[p][1], p])),
  'word/document.xml': `${X}<w:document ${WN}><w:body>${pieces.map((p) => W[p]).join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
  ...Object.fromEntries(parts.map((p) => [p.startsWith('../') ? p.slice(3) : `word/${p}`, W_PARTS[p][2]])),
  ...(parts.includes('fontTable.xml') ? { 'word/_rels/fontTable.xml.rels': rels([['rId1', 'font', 'fonts/a.odttf']]) } : {}),
});

// OpenDocument (OASIS OpenDocument 1.3)
const ON = [['office', 'office'], ['style', 'style'], ['text', 'text'], ['table', 'table'], ['draw', 'drawing'], ['number', 'datastyle'], ['chart', 'chart'], ['fo', 'xsl-fo-compatible'], ['svg', 'svg-compatible']].map(([p, n]) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/"';
const op = (s: string, st = '') => `<text:p${st ? ` text:style-name="${st}"` : ''}>${s}</text:p>`;
const O_STYLES = '<style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="justify"><style:tab-stops><style:tab-stop style:position="1in"/></style:tab-stops></style:paragraph-properties></style:style><style:style style:name="T1" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style><style:style style:name="C1" style:family="table-cell"><style:table-cell-properties fo:border="1pt solid #000000"/></style:style><style:style style:name="G1" style:family="graphic"><style:graphic-properties fo:clip="rect(0.1in, 0.1in, 0.1in, 0.1in)"/></style:style><text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" style:num-suffix="."/></text:list-style>';
const O = {
  tracked: '<text:tracked-changes><text:changed-region text:id="c1"><text:insertion><office:change-info><dc:creator>Researcher</dc:creator><dc:date>2026-01-01T00:00:00</dc:date></office:change-info></text:insertion></text:changed-region></text:tracked-changes>',
  heading: '<text:h text:outline-level="1"><text:bookmark-start text:name="b1"/>Heading<text:bookmark-end text:name="b1"/></text:h>',
  plain: op('plain <text:span text:style-name="T1">bold</text:span><text:s text:c="3"/><text:tab/><text:line-break/><text:a xlink:href="#b1">link</text:a><text:bookmark text:name="b2"/> 中文文字', 'P1'),
  notes: op('<text:change-start text:change-id="c1"/>new<text:change-end text:change-id="c1"/><text:note text:id="n1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>a note</text:p></text:note-body></text:note><office:annotation office:name="a1"><dc:creator>Researcher</dc:creator><text:p>a comment</text:p></office:annotation>noted<office:annotation-end office:name="a1"/>'),
  caption: op('Table <text:sequence text:ref-name="r0" text:name="Table" text:formula="ooow:Table+1" style:num-format="1">1</text:sequence> Yields'),
  refs: op('see <text:sequence-ref text:reference-format="category-and-value" text:ref-name="r0">Table 1</text:sequence-ref> and <text:bookmark-ref text:reference-format="text" text:ref-name="b1">Heading</text:bookmark-ref><text:alphabetical-index-mark text:string-value="aspirin"/><text:page-number text:select-page="current">1</text:page-number>'),
  list: '<text:list text:style-name="L1"><text:list-item><text:p>item</text:p></text:list-item></text:list>',
  table: `<table:table table:name="t1"><table:table-column table:number-columns-repeated="2"/><table:table-row><table:table-cell table:style-name="C1" table:number-rows-spanned="2">${op('tall')}</table:table-cell><table:table-cell table:style-name="C1">${op('b')}</table:table-cell></table:table-row><table:table-row table:number-rows-repeated="1"><table:covered-table-cell/><table:table-cell>${op('<text:sequence-ref text:reference-format="category-and-value" text:ref-name="r0">Table 1</text:sequence-ref>')}</table:table-cell></table:table-row></table:table>`,
  frames: op('<draw:frame draw:style-name="G1" draw:name="f1" text:anchor-type="as-char" svg:width="1in" svg:height="1in"><draw:image xlink:href="Pictures/a.svg"/></draw:frame><draw:frame draw:name="f2" text:anchor-type="paragraph" svg:width="1in" svg:height="1in"><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame>'),
  section: '<text:section text:name="s1"><text:p>in a section</text:p></text:section>',
  contents: '<text:table-of-content text:name="toc1"><text:table-of-content-source text:outline-level="3"/><text:index-body><text:p>Heading 1</text:p></text:index-body></text:table-of-content>',
};
const odt = (...pieces: (keyof typeof O)[]): Parts => odf('text', pieces.map((p) => O[p]).join(''));
const odf = (kind: string, body: string): Parts => ({
  mimetype: `application/vnd.oasis.opendocument.${kind}`,
  'content.xml': `${X}<office:document-content ${ON}><office:automatic-styles>${O_STYLES}</office:automatic-styles><office:body><office:${kind}>${body}</office:${kind}></office:body></office:document-content>`,
  'styles.xml': `${X}<office:document-styles ${ON}><office:styles><style:style style:name="Standard" style:family="paragraph"/><style:style style:name="Heading_20_1" style:family="paragraph" style:parent-style-name="Standard"/></office:styles><office:automatic-styles><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="8.5in" fo:page-height="11in"/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header><text:p>head</text:p></style:header></style:master-page></office:master-styles></office:document-styles>`,
  'Pictures/a.svg': SVG,
});
const oc = (type: string, v: string, shown: string, more = '') => `<table:table-cell office:value-type="${type}" ${type === 'string' ? '' : `office:value="${v}"`}${more}><text:p>${shown}</text:p></table:table-cell>`;
const ODS = odf('spreadsheet', `<table:content-validations><table:content-validation table:name="v1" table:condition="of:cell-content()&gt;0" table:base-cell-address="S1.A1"/></table:content-validations><table:table table:name="S1"><table:shapes><draw:frame draw:name="f1" svg:width="1in" svg:height="1in"><draw:image xlink:href="Pictures/a.svg"/></draw:frame></table:shapes><table:table-column table:number-columns-repeated="2"/><table:table-row>${oc('string', '', 'Yield', ' table:number-columns-spanned="2" table:number-rows-spanned="2"')}<table:covered-table-cell/>${oc('float', '3', '3', ' table:content-validation-name="v1"')}</table:table-row><table:table-row table:number-rows-repeated="1"><table:covered-table-cell table:number-columns-repeated="2"/>${oc('float', '4', '4', ' table:formula="of:=SUM([.A1:.B1])"')}</table:table-row><table:table-row><table:table-cell table:number-columns-repeated="3"/><table:table-cell><office:annotation><text:p>a note</text:p></office:annotation><text:p>x</text:p></table:table-cell></table:table-row></table:table><table:named-expressions><table:named-range table:name="total" table:cell-range-address="$S1.$A$1:.$B$2"/><table:named-expression table:name="n2" table:expression="of:=[.A1]"/></table:named-expressions><table:database-ranges><table:database-range table:name="d1" table:target-range-address="S1.A1:S1.B2"><table:filter><table:filter-condition table:field-number="0" table:operator="=" table:value="3"/></table:filter></table:database-range></table:database-ranges>`);

const RTF = `{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}{\\f1 Times New Roman;}}{\\colortbl;\\red0\\green0\\blue0;\\red51\\green102\\blue153;}{\\stylesheet{\\s0 Normal;}{\\s1\\b heading 1;}}{\\*\\listtable{\\list{\\listlevel\\levelnfc0{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\ls1}}{\\*\\revtbl{Researcher;}}
\\pard\\s1{\\*\\bkmkstart b1}Heading{\\*\\bkmkend b1}\\par
\\pard\\qj plain {\\b bold}{\\sub 2}\\tab {\\cf2 color}\\line {\\revised new}{\\deleted old}{\\footnote \\pard a note\\par}{\\*\\atnid R}{\\*\\atnauthor Researcher}{\\*\\annotation \\pard a comment}\\par
{\\field{\\*\\fldinst SYMBOL 183 "x"}{\\fldrslt \\'20\\b0 {\\field{\\*\\fldinst X}{\\fldrslt }}}}{\\field{\\*\\fldinst EQ \\\\f(1,2){\\field}}{\\fldrslt {}  {\\field{\\fldrslt {}  }}}}{\\field{\\*\\fldinst REF b1}{\\fldrslt Heading}}{\\field{\\*\\fldinst HYPERLINK "https://example.com"}{\\fldrslt link}}{\\field{\\*\\fldinst SEQ Table}{\\fldrslt 1}}{\\xe aspirin}\\par
\\pard\\ls1 item\\par
\\trowd\\clvmgf\\clbrdrt\\brdrs\\cellx1000\\cellx2000\\intbl a\\cell b\\cell\\row \\trowd\\clvmrg\\cellx1000\\cellx2000\\intbl \\cell c\\cell\\row
{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright1000\\shpbottom500{\\sp{\\sn shapeType}{\\sv 202}}{\\shptxt \\pard box\\par}}}{\\header \\pard head\\par}\\sect \\pard end\\par}`;

// PowerPoint
const PN = `${A} xmlns:p="${NS}presentationml/2006/main" xmlns:c="${NS}drawingml/2006/chart"`;
const GRP0 = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
const xf = (x: number, y: number, o = '', w = 914400, h = 457200) => `<a:xfrm${o}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const ap = (s: string, pr = '') => `<a:p>${pr}<a:r><a:rPr lang="en-US" sz="1800"/><a:t>${s}</a:t></a:r></a:p>`;
const sp = (id: number, x: number, y: number, body = ap('box')) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="s${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, y)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="336699"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody></p:sp>`;
const box = (id: number, x: number, y: number) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name=""/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(x, y)}<a:prstGeom prst="rect"/></p:spPr></p:sp>`;
const cxn = (id: number, a: number, b: number, dy = 0) => `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="c${id}"/><p:cNvCxnSpPr><a:stCxn id="${a}" idx="3"/><a:endCxn id="${b}" idx="1"/></p:cNvCxnSpPr><p:nvPr/></p:nvCxnSpPr><p:spPr>${xf(1014400, 328600 + dy, '', 1800000, 0)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`;
const free = `<p:sp><p:nvSpPr><p:cNvPr id="30" name="f"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(0, 0)}<a:custGeom><a:avLst/><a:gdLst><a:gd name="g1" fmla="val 1"/></a:gdLst><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="0"/></a:lnTo><a:cubicBezTo><a:pt x="1" y="2"/><a:pt x="3" y="4"/><a:pt x="5" y="6"/></a:cubicBezTo><a:close/></a:path></a:pathLst></a:custGeom></p:spPr></p:sp>`;
const gfx = (id: number, uri: string, inner: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="g${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1828800" cy="914400"/></p:xfrm><a:graphic><a:graphicData uri="${NS}drawingml/2006/${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;
const tc = (s: string, o = '') => `<a:tc${o}><a:txBody><a:bodyPr/>${ap(s)}</a:txBody><a:tcPr><a:lnL w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:lnL></a:tcPr></a:tc>`;
const anim = (id: number, sp: number) => `<p:par><p:cTn id="${id}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${id + 1}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="${id + 2}" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="${id + 3}" dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="${sp}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>`;
const SHAPES = [
  sp(2, 100000, 100000, `${ap('one', '<a:pPr marL="342900" indent="-342900"><a:buChar char="•"/></a:pPr>')}<a:p><a:r><a:rPr lang="en-US" b="1"/><a:t>two</a:t></a:r><a:br/><a:fld id="{00000000-0000-0000-0000-000000000001}" type="slidenum"><a:rPr lang="en-US"/><a:t>1</a:t></a:fld></a:p>`), sp(3, 2814400, 100000), cxn(4, 2, 3),
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="5" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1"><a:off x="0" y="0"/><a:ext cx="9000000" cy="6000000"/><a:chOff x="0" y="0"/><a:chExt cx="9000000" cy="6000000"/></a:xfrm></p:grpSpPr>${box(6, 100000, 100000)}${box(7, 2814400, 100000)}${cxn(8, 6, 7, 500000)}</p:grpSp>`,
].join('');
const OBJECTS = [
  sp(2, 100000, 100000),
  `<p:pic><p:nvPicPr><p:cNvPr id="9" name="p" descr="A box"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="10000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xf(0, 0)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`,
  free, gfx(10, 'chart', '<c:chart r:id="rId3"/>'),
  gfx(11, 'table', `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="914400"/><a:gridCol w="914400"/></a:tblGrid><a:tr h="370840">${tc('a', ' gridSpan="2"')}${tc('', ' hMerge="1"')}</a:tr><a:tr h="370840">${tc('b', ' rowSpan="1"')}${tc('c')}</a:tr></a:tbl>`),].join('');
const TIMING = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${anim(3, 2)}</p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
const pptx = (shapes: string, more = ''): Parts => ({
  '[Content_Types].xml': types([['ppt/presentation.xml', 'presentationml.presentation.main'], ['ppt/slides/slide1.xml', 'presentationml.slide'], ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ['ppt/charts/chart1.xml', 'drawingml.chart']]),
  '_rels/.rels': rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]),
  'ppt/_rels/presentation.xml.rels': rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'slide', 'slides/slide1.xml']]),
  'ppt/presentation.xml': `${X}<p:presentation ${PN}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
  'ppt/slideMasters/slideMaster1.xml': `${X}<p:sldMaster ${PN}><p:cSld><p:spTree>${GRP0}${sp(2, 0, 0)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle></p:txStyles></p:sldMaster>`,
  'ppt/slides/slide1.xml': `${X}<p:sld ${PN}><p:cSld><p:spTree>${GRP0}${shapes}</p:spTree></p:cSld>${more}</p:sld>`,
  'ppt/slides/_rels/slide1.xml.rels': rels([['rId2', 'image', '../media/a.svg'], ['rId3', 'chart', '../charts/chart1.xml']]),
  'ppt/charts/chart1.xml': CHART, 'ppt/media/a.svg': SVG,
});

// Excel
const SN = `xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${NS}officeDocument/2006/relationships"`;
const at = (c: number, r: number) => `<xdr:col>${c}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
const anchor = (inner: string) => `<xdr:twoCellAnchor><xdr:from>${at(4, 1)}</xdr:from><xdr:to>${at(8, 9)}</xdr:to>${inner}<xdr:clientData/></xdr:twoCellAnchor>`;
const XLSX: Parts = {
  '[Content_Types].xml': types([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet']]),
  '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
  'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml'], ['rId3', 'sharedStrings', 'sharedStrings.xml']]),
  'xl/workbook.xml': `${X}<workbook ${SN}><bookViews><workbookView/></bookViews><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="total">S1!$A$1:$B$2</definedName></definedNames></workbook>`,
  'xl/sharedStrings.xml': `${X}<sst ${SN}><si><t>Yield</t></si><si><r><t>CH</t></r><r><rPr><vertAlign val="subscript"/></rPr><t>3</t></r></si></sst>`,
  'xl/styles.xml': `${X}<styleSheet ${SN}><numFmts><numFmt numFmtId="164" formatCode="0.0"/></numFmts><fonts><font><sz val="11"/><name val="Arial"/></font></fonts><fills><fill><patternFill patternType="none"/></fill></fills><borders><border><left style="thin"/></border></borders><cellStyleXfs><xf/></cellStyleXfs><cellXfs><xf/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs><dxfs><dxf><font><b/></font></dxf></dxfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `${X}<worksheet ${SN}><cols><col min="1" max="2" width="12" customWidth="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>note</t></is></c></row><row r="2"><c r="A2" s="1"><v>1.5</v></c><c r="B2"><f>SUM(A1:A2)</f><v>1.5</v></c><c r="C2"><f t="shared" ref="C2:C3" si="0">A2*2</f><v>3</v></c><c r="D2"><f t="array" ref="D2:D3">A2:A3*2</f><v>3</v></c></row><row r="3"><c r="A3"><v>2</v></c><c r="C3"><f t="shared" si="0"/><v>4</v></c></row></sheetData><autoFilter ref="A1:C3"><filterColumn colId="0"><filters><filter val="1.5"/></filters></filterColumn></autoFilter><mergeCells><mergeCell ref="F1:G2"/></mergeCells><conditionalFormatting sqref="A2:A3"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>1</formula></cfRule></conditionalFormatting><dataValidations><dataValidation type="list" sqref="H1"><formula1>"a,b"</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="A1" location="S1!A2"/></hyperlinks><rowBreaks><brk id="2" man="1"/></rowBreaks><drawing r:id="rId1"/><tableParts><tablePart r:id="rId2"/></tableParts></worksheet>`,
  'xl/worksheets/_rels/sheet1.xml.rels': rels([['rId1', 'drawing', '../drawings/drawing1.xml'], ['rId2', 'table', '../tables/table1.xml'], ['rId3', 'comments', '../comments1.xml']]),
  'xl/tables/table1.xml': `${X}<table ${SN} id="1" name="T1" displayName="T1" ref="A1:C3"><autoFilter ref="A1:C3"/><tableColumns><tableColumn id="1" name="Yield"/><tableColumn id="2" name="CH3"/><tableColumn id="3" name="note"/></tableColumns></table>`,
  'xl/comments1.xml': `${X}<comments ${SN}><authors><author>Researcher</author></authors><commentList><comment ref="A1" authorId="0"><text><r><t>a note</t></r></text></comment></commentList></comments>`,
  'xl/drawings/drawing1.xml': `${X}<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:c="${NS}drawingml/2006/chart" ${A}>${anchor(`<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="c"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${NS}drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame>`)}${anchor(`<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="3" name="p"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>${xf(0, 0)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`)}${anchor(`<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="4" name="s"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>${xf(0, 0)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr><xdr:txBody><a:bodyPr/>${ap('box')}</xdr:txBody></xdr:sp>`)}</xdr:wsDr>`,
  'xl/drawings/_rels/drawing1.xml.rels': rels([['rId1', 'chart', '../charts/chart1.xml'], ['rId2', 'image', '../media/a.svg']]),
  'xl/charts/chart1.xml': CHART, 'xl/media/a.svg': SVG,
};

const own = JSON.stringify({ runs: [{ text: 'Aspirin ' }, { text: 'bold', bold: true }], paras: [{ align: 'left' }], looks: [{ bold: true }],
  objects: { 0: { kind: 'note', runs: [{ text: 'a note' }] }, 1: { kind: 'ref', target: 0 }, 2: { kind: 'table', table: { cols: [50], head: 0, lines: 'acs', rows: [[{ runs: [{ text: 'a cell' }] }]] } } }, references: [{ id: 'r1', title: 'a paper' }], shown: { 1: '1' } });
const HTML = `<html><head><style>p.a{color:red} b.c{color:blue}</style></head><body><h1 id="h1">Title</h1><p class="a">one <b class="c">two</b><sub>2</sub><br><a href="https://example.com">link</a></p><ul><li>item<ol><li>inner</li></ol></li></ul><table><tr><td colspan="2" rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table><pre>x  y</pre></body></html>`;

const CDXML = `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.4"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/></colortable><page id="1"><group id="20"><fragment id="2"><n id="3" p="100 100"/><n id="4" p="114 108" Geometry="Tetrahedral" BondOrdering="6 7"/><n id="5" p="128 100" Element="8" NumHydrogens="1"><t p="125 104"><s font="3" size="10">OH</s></t></n><b id="6" B="3" E="4"/><b id="7" B="4" E="5" Display="WedgeBegin"/></fragment></group><fragment id="30"><n id="31" p="200 100"/><n id="32" p="214 108" NodeType="Fragment"><t p="211 112"><s font="3" size="10">OMe</s></t><fragment id="33"><n id="34" p="214 108" Element="8" NumHydrogens="0"/><n id="35" p="228 100"/><n id="36" p="200 100" NodeType="ExternalConnectionPoint"/><b id="37" B="34" E="35"/><b id="38" B="36" E="34"/></fragment></n><b id="39" B="31" E="32"/></fragment><t id="8" p="150 150"><s font="3" size="10">95</s><s font="3" size="10" face="32">2</s></t><arrow id="9" Head3D="170 100 0" Tail3D="140 100 0" ArrowheadHead="Full" ArrowheadType="Solid" HeadSize="1000"/><curve id="10" CurvePoints="1 1 2 2 3 3 4 4 5 5 6 6"/><graphic id="11" BoundingBox="10 10 40 40" GraphicType="Rectangle"/><bracketedgroup id="12" BracketedObjectIDs="3 4"><bracketattachment id="13" GraphicID="14"/></bracketedgroup><graphic id="14" BoundingBox="90 90 90 120" GraphicType="Bracket" BracketType="Square"/><scheme id="15"><step id="16" ReactionStepReactants="2" ReactionStepProducts="30" ReactionStepArrows="9"/></scheme></page></CDXML>`;

/**
 * A slide that Chemweave wrote, which says more than PowerPoint's own (here which shape a line is joined to): a box
 * joined to a box, in a group flipped left to right, the line a little off the boxes as if moved since.
 */
async function ownSlide(): Promise<Parts> {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  doc.edit('Draw', () => {
    const a = doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 160, y2: 140, color: '#000000' }), b = doc.addShape({ kind: 'geo', geo: 'rect', x1: 300, y1: 100, x2: 360, y2: 140, color: '#000000' });
    doc.addArrow({ headStyle: 'none', tail: gluePoint(a, 3), head: gluePoint(b, 1), from: { shape: a.id, port: 3 }, to: { shape: b.id, port: 1 } } as never);
  });
  const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(0); } });
  const parts = Object.fromEntries(Object.entries(unzipSync(bytes)).filter(([p]) => /\.(?:xml|rels)$/.test(p)).map(([p, b]) => [p, strFromU8(b)]));
  const slide = 'ppt/slides/slide1.xml', xml = parts[slide], from = xml.search(/<p:(?:sp|cxnSp)>/), to = xml.lastIndexOf('</p:spTree>');
  const items = xml.slice(from, to).replace(/(<p:cxnSp>[\s\S]*?<a:off x="\d+" y=")(\d+)/, (_m, a: string, y: string) => a + (Number(y) + 500000));
  return { ...parts, [slide]: `${xml.slice(0, from)}<p:grpSp><p:nvGrpSpPr><p:cNvPr id="900" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm flipH="1"><a:off x="0" y="0"/><a:ext cx="9000000" cy="6000000"/><a:chOff x="0" y="0"/><a:chExt cx="9000000" cy="6000000"/></a:xfrm></p:grpSpPr>${items}</p:grpSp>${xml.slice(to)}` };
}

/**
 * The files, by kind and what they hold ('docx, text'): the word before the comma is the reader in OPEN
 * (tests/growth-files.ts). `skip`: its parts that another file tries.
 */
export const SAMPLES: Record<string, { parts: Parts | (() => Promise<Parts>); skip?: RegExp }> = {
  'docx, text': { parts: docx(['heading', 'plain', 'changes', 'item', 'control', 'cjk'], ['styles.xml', 'numbering.xml', 'header1.xml']) },
  'docx, notes': { parts: docx(['notes'], ['footnotes.xml', 'endnotes.xml', 'comments.xml']) },
  'docx, tables and references': { parts: docx(['heading', 'caption', 'refs', 'table'], []) },
  'docx, fields and shared parts': { parts: docx(['formula', 'symbol', 'numbered', 'inner', 'cml'], ['b.docx', 'fontTable.xml', 'fonts/a.odttf', '../customXml/item1.xml']), skip: /\.odttf$/ },
  'docx, objects': { parts: docx(['picture', 'box', 'math', 'chunk'], ['media/a.svg', 'a.html']) },
  si: { parts: docx(['heading', 'plain', 'changes', 'item', 'control', 'table'], []) },
  // (one reader reads the charts of all three Office formats: src/io/office-chart.ts)
  'docx, chart': { parts: docx(['chart'], ['charts/chart1.xml']), skip: /document\.xml$/ },
  'odt, text': { parts: odt('tracked', 'heading', 'plain', 'notes', 'list', 'section', 'contents') },
  'odt, tables and references': { parts: odt('heading', 'caption', 'refs', 'table'), skip: /^styles/ },
  'odt, objects': { parts: odt('frames'), skip: /^styles/ },
  rtf: { parts: { '': RTF } },
  'pptx, shapes': { parts: pptx(SHAPES, TIMING), skip: /charts/ },
  'pptx, objects': { parts: pptx(OBJECTS), skip: /charts|slideMaster|presentation/ },
  'pptx, written here': { parts: ownSlide, skip: /^(?!ppt\/slides\/slide1\.xml)/ },
  xlsx: { parts: XLSX, skip: /charts/ },
  ods: { parts: ODS },
  html: { parts: { '': HTML } },
  'own copy': { parts: { '': own } },
  cdxml: { parts: { '': CDXML } },
  cdx: { parts: { '': CDXML } },
};
