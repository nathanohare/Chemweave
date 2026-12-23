// @vitest-environment jsdom
//
// Other programs' data in Word files survives a save here: custom XML parts (Chem4Word's CML,
// a template's data), custom document properties, document variables, Office add-ins' settings,
// and content controls round text and paragraphs. Chem4Word's structures open as drawings,
// stay linked to their CML, and the CML is written afresh only when the structure is changed.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { readCml, writeCml, cmlGuid } from '../src/io/cml';
import { relativeTarget } from '../src/io/kept-parts';
import type { Contents } from '../src/model';
import { Doc } from '../src/model';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import type { TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = {
  async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; },
  async svgToPng() { return PNG; },
};
const readDeps = { cml: (t: string) => readCml(t), drawingSize: () => ({ w: 40, h: 40 }) };

const u8 = (s: string): Uint8Array => { const b = strToU8(s); const o = new Uint8Array(b.length); o.set(b); return o; };
const parts = (bytes: Uint8Array): Record<string, string> => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([k, v]) => [k, strFromU8(v)]));

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const DML = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const GUID = '7c1d9e2a5b3f4a6c8d0e1f2a3b4c5d6e';
const CML = `<?xml version="1.0" encoding="utf-8"?><cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><c4w:customXmlPartGuid>${GUID}</c4w:customXmlPartGuid><cml:molecule id="m1">`
  + '<cml:atomArray><cml:atom id="a1" elementType="C" x2="0" y2="0"/><cml:atom id="a2" elementType="C" x2="17.32" y2="10"/><cml:atom id="a3" elementType="O" x2="34.64" y2="0" formalCharge="-1"/><cml:atom id="a4" elementType="OMe" x2="17.32" y2="30"/></cml:atomArray>'
  + '<cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"><cml:bondStereo>W</cml:bondStereo></cml:bond><cml:bond id="b2" atomRefs2="a2 a3" order="D"/><cml:bond id="b3" atomRefs2="a2 a4" order="S"/></cml:bondArray>'
  + '</cml:molecule></cml:cml>';
const OTHER_XML = '<?xml version="1.0"?><p:properties xmlns:p="http://schemas.microsoft.com/office/2006/metadata/properties"><documentManagement><Project>Aldol</Project></documentManagement></p:properties>';
const props = (id: string, ns: string) => `<?xml version="1.0"?><ds:datastoreItem ds:itemID="${id}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs><ds:schemaRef ds:uri="${ns}"/></ds:schemaRefs></ds:datastoreItem>`;

/** A Word file as Word with Chem4Word, a document-management system and an add-in would leave it. */
function wordFile(): Uint8Array {
  const chem = `<w:sdt><w:sdtPr><w:alias w:val="Chemistry"/><w:tag w:val="${GUID}"/><w:id w:val="99"/><w:lock w:val="contentLocked"/></w:sdtPr><w:sdtContent><w:r><w:drawing><wp:inline><wp:extent cx="508000" cy="508000"/><wp:docPr id="5" name="Group 5"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:sdtContent></w:sdt>`;
  const body = '<w:p><w:r><w:t xml:space="preserve">Prepared by </w:t></w:r>'
    + '<w:sdt><w:sdtPr><w:alias w:val="Author"/><w:tag w:val="author-field"/><w:id w:val="7"/><w:dataBinding w:storeItemID="{11111111-2222-3333-4444-555555555555}" w:xpath="/p:properties/documentManagement/Project"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>Robin</w:t></w:r></w:sdtContent></w:sdt>'
    + '<w:r><w:t>.</w:t></w:r></w:p>'
    + `<w:p>${chem}</w:p>`
    + '<w:sdt><w:sdtPr><w:tag w:val="whole-block"/><w:id w:val="8"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Locked paragraph</w:t></w:r></w:p></w:sdtContent></w:sdt>'
    + '<w:p><w:r><w:t>After</w:t></w:r></w:p>';
  const files: Record<string, string> = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Override PartName="/word/webextensions/taskpanes.xml" ContentType="application/vnd.ms-office.webextensiontaskpanes+xml"/><Override PartName="/word/webextensions/webextension1.xml" ContentType="application/vnd.ms-office.webextension+xml"/></Types>',
    '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${R}custom-properties" Target="docProps/custom.xml"/><Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2011/relationships/webextensiontaskpanes" Target="word/webextensions/taskpanes.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}customXml" Target="../customXml/item1.xml"/><Relationship Id="rId2" Type="${R}customXml" Target="../customXml/item2.xml"/><Relationship Id="rId3" Type="${R}settings" Target="settings.xml"/></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document ${W} ${DML}><w:body>${body}</w:body></w:document>`,
    'word/settings.xml': `<?xml version="1.0"?><w:settings ${W}><w:docVars><w:docVar w:name="LabNotebook" w:val="AB-2-114"/></w:docVars></w:settings>`,
    'customXml/item1.xml': OTHER_XML,
    'customXml/_rels/item1.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}customXmlProps" Target="itemProps1.xml"/></Relationships>`,
    'customXml/itemProps1.xml': props('{11111111-2222-3333-4444-555555555555}', 'http://schemas.microsoft.com/office/2006/metadata/properties'),
    'customXml/item2.xml': CML,
    'customXml/_rels/item2.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}customXmlProps" Target="itemProps2.xml"/></Relationships>`,
    'customXml/itemProps2.xml': props('{AAAAAAAA-2222-3333-4444-555555555555}', 'http://www.xml-cml.org/schema'),
    'docProps/custom.xml': '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Client"><vt:lpwstr>Example</vt:lpwstr></property><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="3" name="ZOTERO_PREF_1"><vt:lpwstr>&lt;data/&gt;</vt:lpwstr></property></Properties>',
    'word/webextensions/taskpanes.xml': '<?xml version="1.0"?><wetp:taskpanes xmlns:wetp="http://schemas.microsoft.com/office/webextensions/taskpanes/2010/11" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><wetp:taskpane dockstate="right" visibility="0" width="350" row="0"><wetp:webextensionref r:id="rId1"/></wetp:taskpane></wetp:taskpanes>',
    'word/webextensions/_rels/taskpanes.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2011/relationships/webextension" Target="webextension1.xml"/></Relationships>',
    'word/webextensions/webextension1.xml': '<?xml version="1.0"?><we:webextension xmlns:we="http://schemas.microsoft.com/office/webextensions/webextension/2010/11" id="{X}"><we:reference id="wa104382081" version="1.0.0.0" store="en-US" storeType="OMEX"/><we:properties><we:property name="citations" value="&quot;stored&quot;"/></we:properties></we:webextension>',
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, u8(v)])));
}

describe('Chem4Word CML', () => {
  it('reads atoms, bonds, charges, groups and wedges, and writes them back with the id', () => {
    const c = readCml(CML)!;
    expect(c.atoms.map((a) => a.label ?? a.z)).toEqual([6, 6, 8, 'OMe']);
    expect(c.atoms[2].charge).toBe(-1);
    expect(c.bonds.map((b) => [b.order, b.display])).toEqual([[1, 'wedge'], [2, 'solid'], [1, 'solid']]);
    const again = writeCml(c, GUID);
    expect(cmlGuid(again)).toBe(GUID);
    const back = readCml(again)!;
    expect(back.atoms.map((a) => a.label ?? a.z)).toEqual([6, 6, 8, 'OMe']);
    expect(back.bonds.map((b) => [b.order, b.display])).toEqual([[1, 'wedge'], [2, 'solid'], [1, 'solid']]);
    // Chem4Word's scale: bonds of 20
    const [p, q] = [back.atoms[0], back.atoms[1]];
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeCloseTo(20, 1);
  });

  it('keeps two molecules apart when both number their atoms from a1 (found in the 2026-11-03 review)', () => {
    const mol = (id: string, x: number, el: string) => `<cml:molecule id="${id}"><cml:atomArray><cml:atom id="a1" elementType="C" x2="${x}" y2="0"/><cml:atom id="a2" elementType="${el}" x2="${x + 20}" y2="0"/></cml:atomArray><cml:bondArray><cml:bond id="b1" atomRefs2="a1 a2" order="S"/></cml:bondArray></cml:molecule>`;
    const two = `<cml:cml xmlns:cml="http://www.xml-cml.org/schema" xmlns:c4w="http://www.chem4word.com/cml"><cml:molecule id="m0">${mol('m1', 0, 'O')}${mol('m2', 100, 'N')}</cml:molecule></cml:cml>`;
    const c = readCml(two)!;
    const el = new Map(c.atoms.map((a) => [a.id, a.z]));
    expect(c.bonds.map((b) => [el.get(b.a1), el.get(b.a2)])).toEqual([[6, 8], [6, 7]]);
  });

  it('keeps Chem4Word\'s names and formula for a structure only moved, not for one changed (found in the 2026-11-03 review)', () => {
    const named = CML.replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name dictRef="chem4word:Synonym">methyl ester anion</cml:name><cml:formula concise="C 3 O 2"/>');
    const c = readCml(named)!;
    const moved = { ...c, atoms: c.atoms.map((a) => ({ ...a, x: a.x + 50, y: a.y + 7 })) };
    const kept = writeCml(moved, GUID, named);
    expect(kept).toContain('<cml:name dictRef="chem4word:Synonym">methyl ester anion</cml:name>');
    expect(kept).toContain('<cml:formula concise="C 3 O 2"/>');
    expect(readCml(kept)!.atoms).toHaveLength(4);
    // a wedge flipped: no longer the same compound, so its name goes
    const flipped = { ...c, bonds: c.bonds.map((b, i) => (i === 0 ? { ...b, display: 'hashWedge' as const } : b)) };
    expect(writeCml(flipped, GUID, named)).not.toContain('methyl ester anion');
  });

  it('writes a label that is just the element with hydrogens as the element', () => {
    const c: Contents = { atoms: [{ id: 1, x: 0, y: 0, z: 7, label: 'NH2', charge: 0, isotope: 0, just: 'auto' }, { id: 2, x: 14, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [{ id: 3, a1: 1, a2: 2, order: 1, display: 'solid', dpos: 'auto' }], captions: [], arrows: [], shapes: [] };
    expect(writeCml(c, 'g')).toContain('elementType="N"');
  });
});

describe('other programs\u2019 data in Word files', () => {
  it('reads the data it keeps, and Chem4Word\u2019s structure as a drawing linked to its CML', async () => {
    const { doc } = await readDocx(wordFile(), readDeps);
    expect(doc.kept?.xml?.map((x) => x.xml)).toEqual([OTHER_XML, CML]);
    expect(doc.kept?.xml?.[0].props).toContain('{11111111-2222-3333-4444-555555555555}');
    expect(doc.kept?.props?.join('')).toContain('Client');
    expect(doc.kept?.props?.join('')).not.toContain('ZOTERO_PREF');
    expect(doc.kept?.vars).toContain('LabNotebook');
    expect(doc.kept?.trees?.[0].parts.map((p) => p.path)).toEqual(['word/webextensions/taskpanes.xml', 'word/webextensions/webextension1.xml']);
    const drawing = Object.values(doc.objects).find((o) => o.kind === 'drawing');
    expect(drawing?.kind === 'drawing' && drawing.c4w?.guid).toBe(GUID);
    expect(drawing?.kind === 'drawing' && drawing.contents.atoms.length).toBe(4);
    // the content controls: round "Robin", round the structure, and round the locked paragraph
    expect(Object.keys(doc.controls ?? {})).toHaveLength(3);
    expect(doc.runs.find((r) => r.text === 'Robin')?.cc).toBeTruthy();
    expect(doc.runs.find((r) => r.text.includes('Prepared'))?.cc).toBeUndefined();
    expect(doc.paras.filter((p) => p.cc)).toHaveLength(1);
  });

  it('writes it all back where Word and the add-ins look for it', async () => {
    const { doc } = await readDocx(wordFile(), readDeps);
    const out = parts(await writeDocx(doc, deps, 't'));
    // our own part first, then the kept ones with their properties (the data binding's store id intact)
    expect(out['customXml/item1.xml']).toContain('chemIllustrator');
    expect(out['customXml/item2.xml']).toBe(OTHER_XML);
    expect(out['customXml/itemProps2.xml']).toContain('{11111111-2222-3333-4444-555555555555}');
    expect(out['customXml/item3.xml']).toBe(CML);
    expect(out['customXml/_rels/item3.xml.rels']).toContain('itemProps3.xml');
    expect(out['word/_rels/document.xml.rels']).toContain('../customXml/item3.xml');
    expect(out['docProps/custom.xml']).toContain('name="Client"');
    expect(out['word/settings.xml']).toMatch(/<\/w:compat><w:docVars[^>]*>.*LabNotebook/);
    expect(out['word/webextensions/webextension1.xml']).toContain('citations');
    expect(out['_rels/.rels']).toContain('word/webextensions/taskpanes.xml');
    expect(out['word/webextensions/_rels/taskpanes.xml.rels']).toContain('webextension1.xml');
    expect(out['[Content_Types].xml']).toContain('application/vnd.ms-office.webextension+xml');
    // the content controls round the same things, with fresh ids and the binding kept
    const body = out['word/document.xml'];
    expect(body).toMatch(/<w:sdt><w:sdtPr><w:alias[^>]*w:val="Author"\/><w:tag[^>]*w:val="author-field"\/><w:id w:val="\d+"\/><w:dataBinding[^>]*\/><w:text[^>]*\/><\/w:sdtPr><w:sdtContent>(?:(?!<\/w:sdtContent>).)*Robin(?:(?!<\/w:sdtContent>).)*<\/w:sdtContent><\/w:sdt>/s);
    expect(body).toMatch(new RegExp(`<w:tag[^>]*w:val="${GUID}"/><w:id w:val="\\d+"/><w:lock[^>]*/></w:sdtPr><w:sdtContent>(?:(?!</w:sdtContent>).)*<w:drawing>`, 's'));
    expect(body).toMatch(/<w:sdt><w:sdtPr><w:tag[^>]*w:val="whole-block"\/><w:id w:val="\d+"\/><\/w:sdtPr><w:sdtContent><w:p>(?:(?!<\/w:sdtContent>).)*Locked paragraph(?:(?!<\/w:sdtContent>).)*<\/w:p><\/w:sdtContent><\/w:sdt>/s);
    expect(body).not.toMatch(/whole-block(?:(?!<\/w:sdt>).)*After/s);
  });

  it('opens its own saved file the same way again', async () => {
    const { doc } = await readDocx(wordFile(), readDeps);
    const { doc: again } = await readDocx(await writeDocx(doc, deps, 't'), readDeps);
    expect(again.kept?.xml?.map((x) => x.xml)).toEqual([OTHER_XML, CML]);
    expect(Object.keys(again.controls ?? {})).toHaveLength(3);
    const drawing = Object.values(again.objects).find((o) => o.kind === 'drawing');
    expect(drawing?.kind === 'drawing' && drawing.c4w?.guid).toBe(GUID);
  });

  it('writes Chem4Word\u2019s CML afresh only when the structure was changed here', async () => {
    const { doc } = await readDocx(wordFile(), readDeps);
    const drawing = Object.values(doc.objects).find((o) => o.kind === 'drawing')!;
    if (drawing.kind !== 'drawing') throw new Error('no drawing');
    drawing.contents = { ...drawing.contents, bonds: drawing.contents.bonds.map((b, i) => (i === 2 ? { ...b, order: 2 } : b)) };
    const out = parts(await writeDocx(doc, deps, 't'));
    const cml = out['customXml/item3.xml'];
    expect(cml).not.toBe(CML);
    expect(cmlGuid(cml)).toBe(GUID);
    expect(readCml(cml)!.bonds.map((b) => b.order)).toEqual([1, 2, 2]);
    expect(out['customXml/item2.xml']).toBe(OTHER_XML);
  });

  it('does not write one copy\'s change into the CML another copy shares (outside review #223)', async () => {
    // Word copies a Chem4Word control with its tag, so two controls can name one CML part. Changing
    // one copy here must not change the structure the other shows in Chem4Word.
    const files = unzipSync(wordFile());
    const doc0 = strFromU8(files['word/document.xml']);
    const chem = /<w:p><w:sdt><w:sdtPr><w:alias w:val="Chemistry"\/>.*?<\/w:sdt><\/w:p>/.exec(doc0)![0];
    files['word/document.xml'] = u8(doc0.replace(chem, chem + chem.replace('w:id w:val="99"', 'w:id w:val="100"').replace('docPr id="5" name="Group 5"', 'docPr id="6" name="Group 6"')));
    const { doc } = await readDocx(zipSync(files), readDeps);
    const drawings = Object.values(doc.objects).filter((o) => o.kind === 'drawing');
    expect(drawings).toHaveLength(2);
    const one = drawings[0];
    if (one.kind !== 'drawing') throw new Error('no drawing');
    one.contents = { ...one.contents, bonds: one.contents.bonds.map((b, i) => (i === 2 ? { ...b, order: 2 } : b)) };
    const out = parts(await writeDocx(doc, deps, 't'));
    expect(out['customXml/item3.xml']).toBe(CML);
    // and both open here as they were saved (the changed one from this program's own part)
    const back = Object.values((await readDocx(await writeDocx(doc, deps, 't'), readDeps)).doc.objects).filter((o) => o.kind === 'drawing');
    expect(back.map((o) => o.kind === 'drawing' && o.contents.bonds.map((b) => b.order))).toEqual([[1, 2, 2], [1, 2, 1]]);
  });

  it('takes a copy changed here out of the Chem4Word control it shares so Chem4Word never shows the old chemistry for it', async () => {
    // Word copies a Chem4Word control with its tag (ECMA-376 Part 1 §17.5.2.42 w:tag), so the two
    // copies name one CML part; the copy left unchanged keeps it, the changed one is written as a
    // picture of its own, its structure kept in this program's own part
    const files = unzipSync(wordFile());
    const doc0 = strFromU8(files['word/document.xml']);
    const chem = /<w:p><w:sdt><w:sdtPr><w:alias w:val="Chemistry"\/>.*?<\/w:sdt><\/w:p>/.exec(doc0)![0];
    files['word/document.xml'] = u8(doc0.replace(chem, chem + chem.replace('w:id w:val="99"', 'w:id w:val="100"').replace('docPr id="5" name="Group 5"', 'docPr id="6" name="Group 6"')));
    const { doc } = await readDocx(zipSync(files), readDeps);
    const one = Object.values(doc.objects).filter((o) => o.kind === 'drawing')[1];
    if (one.kind !== 'drawing') throw new Error('no drawing');
    one.contents = { ...one.contents, bonds: one.contents.bonds.map((b, i) => (i === 2 ? { ...b, order: 2 } : b)) };
    const saved = await writeDocx(doc, deps, 't');
    const main = parts(saved)['word/document.xml'];
    expect(main.split(`<w:tag w:val="${GUID}"/>`).length - 1).toBe(1);
    const back = Object.values((await readDocx(saved, readDeps)).doc.objects).filter((o) => o.kind === 'drawing');
    expect(back.map((o) => o.kind === 'drawing' && !!o.c4w)).toEqual([true, false]);
    expect(back.map((o) => o.kind === 'drawing' && o.contents.bonds.map((b) => b.order))).toEqual([[1, 2, 1], [1, 2, 2]]);
  });

  it('leaves out the CML of a Chem4Word structure deleted here, and keeps the rest (#759)', async () => {
    const { doc } = await readDocx(wordFile(), readDeps);
    // the structure deleted: its character taken out of the text (with its content control's run)
    const id = Number(Object.entries(doc.objects).find(([, o]) => o.kind === 'drawing')![0]);
    const at = doc.runs.findIndex((r) => r.obj === id);
    doc.runs = doc.runs.filter((_, i) => i !== at);
    const out = parts(await writeDocx(doc, deps, 't'));
    const items = Object.keys(out).filter((k) => /^customXml\/item\d+\.xml$/.test(k)).sort();
    // our own part and the document-management data, numbered without a gap, and no CML
    expect(items).toEqual(['customXml/item1.xml', 'customXml/item2.xml']);
    expect(out['customXml/item2.xml']).toBe(OTHER_XML);
    expect(Object.values(out).some((x) => x.includes(GUID))).toBe(false);
    expect(out['customXml/itemProps3.xml']).toBeUndefined();
    expect(out['word/_rels/document.xml.rels']).not.toContain('item3.xml');
    expect(out['[Content_Types].xml']).not.toContain('itemProps3.xml');
    // (and while the structure is there, its CML stays)
    const { doc: whole } = await readDocx(wordFile(), readDeps);
    expect(parts(await writeDocx(whole, deps, 't'))['customXml/item3.xml']).toBe(CML);
  });

  /** The file read, with its Chem4Word structure deleted (its character taken out of the text). */
  const withoutStructure = async (files = unzipSync(wordFile())) => {
    const { doc } = await readDocx(zipSync(files), readDeps);
    const id = Number(Object.entries(doc.objects).find(([, o]) => o.kind === 'drawing')![0]);
    doc.runs = doc.runs.filter((r) => r.obj !== id);
    return doc;
  };
  const savedCml = async (doc: Awaited<ReturnType<typeof withoutStructure>>) => Object.values(parts(await writeDocx(doc, deps, 't'))).some((x) => x === CML);

  it('keeps the CML of a deleted structure while a Chem4Word label control ("prefix:id") still names it', async () => {
    // Chem4Word's labels (a formula, a name) are content controls tagged with a prefix, a colon and the structure's id
    const files = unzipSync(wordFile());
    files['word/document.xml'] = u8(strFromU8(files['word/document.xml']).replace('<w:p><w:r><w:t>After</w:t></w:r></w:p>',
      `<w:p><w:sdt><w:sdtPr><w:tag w:val="2m1.f1:${GUID}"/><w:id w:val="12"/></w:sdtPr><w:sdtContent><w:r><w:t>Label</w:t></w:r></w:sdtContent></w:sdt></w:p><w:p><w:r><w:t>After</w:t></w:r></w:p>`));
    expect(await savedCml(await withoutStructure(files))).toBe(true);
  });

  it('reads a content control\'s tag whatever the order of its attributes', async () => {
    const doc = await withoutStructure();
    // the whole-paragraph control, its tag now the structure's id, written with another attribute first
    const block = Object.entries(doc.controls ?? {}).find(([, c]) => c.head.includes('whole-block'))![0];
    doc.controls![block] = { ...doc.controls![block], head: `<w:tag xmlns:x="urn:example" x:note="1"  w:val='${GUID}' />` };
    expect(await savedCml(doc)).toBe(true);
  });

  it('keeps the CML of a deleted structure that a part kept as Word wrote it still names (building blocks)', async () => {
    const doc = await withoutStructure();
    const glossary = `<?xml version="1.0"?><w:glossaryDocument ${W}><w:docParts><w:docPart><w:docPartBody><w:sdt><w:sdtPr><w:tag w:val="${GUID}"/></w:sdtPr><w:sdtContent><w:p/></w:sdtContent></w:sdt></w:docPartBody></w:docPart></w:docParts></w:glossaryDocument>`;
    doc.kept = { ...doc.kept, trees: [...(doc.kept?.trees ?? []), { from: 'main', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/glossaryDocument', path: 'word/glossary/document.xml', parts: [{ path: 'word/glossary/document.xml', xml: glossary, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.glossary+xml' }], rels: [] }] };
    expect(await savedCml(doc)).toBe(true);
  });

  it('keeps content controls in table cells, text boxes and headers through a save (#758)', async () => {
    const inline = (tag: string, text: string) => `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="1"/><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>${text}</w:t></w:r></w:sdtContent></w:sdt>`;
    const block = (tag: string, text: string) => `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="2"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:sdtContent></w:sdt>`;
    const cellP = `<w:p><w:r><w:t xml:space="preserve">Yield: </w:t></w:r>${inline('cell-inline', '85%')}</w:p>`;
    const table = '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'
      + `<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${cellP}</w:tc><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${block('cell-block', 'Checked by')}<w:p/></w:tc></w:tr></w:tbl>`;
    const box = '<w:p><w:r><w:drawing><wp:anchor behindDoc="0" distT="0" distB="0" distL="0" distR="0" simplePos="0" locked="0" layoutInCell="1" allowOverlap="1" relativeHeight="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
      + '<wp:extent cx="1270000" cy="635000"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Text Box 3"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>'
      + `<wps:txbx><w:txbxContent>${block('box-block', 'Boxed')}<w:p>${inline('box-inline', 'Sample A')}</w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
    const header = `<?xml version="1.0"?><w:hdr ${W}>${block('head-block', 'Example Lab')}<w:p><w:r><w:t xml:space="preserve">Notebook </w:t></w:r>${inline('head-inline', 'AB-1')}</w:p></w:hdr>`;
    const WPS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
    const files: Record<string, string> = {
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
      '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/_rels/document.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}header" Target="header1.xml"/></Relationships>`,
      'word/document.xml': `<?xml version="1.0"?><w:document ${W} ${DML} ${WPS}><w:body><w:p><w:r><w:t>Before</w:t></w:r></w:p>${table}${box}<w:p><w:r><w:t>After</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
      'word/header1.xml': header,
    };
    const { doc } = await readDocx(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, u8(v)]))), readDeps);
    const tags = (c: Record<string, { head: string }> | undefined) => Object.values(c ?? {}).map((x) => /w:val="([^"]*)"/.exec(x.head)?.[1]).sort();
    const ALL = ['box-block', 'box-inline', 'cell-block', 'cell-inline', 'head-block', 'head-inline'];
    expect(tags(doc.controls)).toEqual(ALL);
    const out = parts(await writeDocx(doc, deps, 't'));
    const body = out['word/document.xml'];
    const head = Object.entries(out).find(([k]) => /^word\/header\d*\.xml$/.test(k))?.[1] ?? '';
    // each control round what it was round: a cell's text and paragraph, a box's, the header's
    expect(body).toMatch(/<w:tc>(?:(?!<\/w:tc>).)*<w:tag w:val="cell-inline"\/>(?:(?!<\/w:sdtContent>).)*85%(?:(?!<\/w:tc>).)*<\/w:tc>/s);
    expect(body).toMatch(/<w:tc>(?:(?!<\/w:tc>).)*<w:sdt><w:sdtPr><w:tag w:val="cell-block"\/><w:id w:val="\d+"\/><\/w:sdtPr><w:sdtContent><w:p>(?:(?!<\/w:sdtContent>).)*Checked by(?:(?!<\/w:sdtContent>).)*<\/w:sdtContent><\/w:sdt>/s);
    expect(body).toMatch(/<w:txbxContent><w:sdt><w:sdtPr><w:tag w:val="box-block"\/>(?:(?!<\/w:sdtContent>).)*Boxed/s);
    expect(body).toMatch(/<w:txbxContent>(?:(?!<\/w:txbxContent>).)*<w:tag w:val="box-inline"\/>(?:(?!<\/w:sdtContent>).)*Sample A/s);
    expect(head).toMatch(/<w:sdt><w:sdtPr><w:tag w:val="head-block"\/>(?:(?!<\/w:sdtContent>).)*Example Lab/s);
    expect(head).toMatch(/<w:tag w:val="head-inline"\/>(?:(?!<\/w:sdtContent>).)*AB-1/s);
    for (const x of [body, head]) expect(new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
    // and opens with all of them again
    const { doc: again } = await readDocx(await writeDocx(doc, deps, 't'), readDeps);
    expect(tags(again.controls)).toEqual(ALL);
  });

  it('keeps a content control round a paragraph or text that holds a text box out of the box, and writes it once (#758)', async () => {
    // ECMA-376 Part 1, 17.5.2.29 (block-level sdt round a paragraph) and 17.5.2.31 (run-level sdt
    // round a run): the text box's own paragraphs (w:txbxContent, 17.17.1.1) are not in the control
    const boxRun = (n: number, text: string) => `<w:r><w:drawing><wp:anchor behindDoc="0" distT="0" distB="0" distL="0" distR="0" simplePos="0" locked="0" layoutInCell="1" allowOverlap="1" relativeHeight="${n}"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
      + `<wp:extent cx="1270000" cy="635000"/><wp:wrapTopAndBottom/><wp:docPr id="${n}" name="Text Box ${n}"/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>`
      + `<wps:txbx><w:txbxContent><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
    const WPS = 'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
    const body = `<w:sdt><w:sdtPr><w:tag w:val="outer-block"/><w:id w:val="1"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t xml:space="preserve">Lead </w:t></w:r>${boxRun(3, 'Boxed')}</w:p></w:sdtContent></w:sdt>`
      + `<w:p><w:sdt><w:sdtPr><w:tag w:val="outer-inline"/><w:id w:val="2"/></w:sdtPr><w:sdtContent><w:r><w:t xml:space="preserve">Label </w:t></w:r>${boxRun(4, 'Inside')}</w:sdtContent></w:sdt></w:p>`;
    const files: Record<string, string> = {
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
      '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/document.xml': `<?xml version="1.0"?><w:document ${W} ${DML} ${WPS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
    };
    const { doc } = await readDocx(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, u8(v)]))), readDeps);
    const boxes = Object.values(doc.objects).filter((o) => o.kind === 'textbox') as Extract<DocText['objects'][number], { kind: 'textbox' }>[];
    expect(boxes).toHaveLength(2);
    for (const b of boxes) {
      expect(b.runs.some((r) => r.cc)).toBe(false);
      expect((b.paras ?? []).some((p) => p.cc)).toBe(false);
    }
    const out = parts(await writeDocx(doc, deps, 't'))['word/document.xml'];
    expect(out.match(/w:val="outer-block"/g)).toHaveLength(1);
    expect(out.match(/w:val="outer-inline"/g)).toHaveLength(1);
  });

  it('works out relationship targets between parts', () => {
    expect(relativeTarget('word/document.xml', 'customXml/item2.xml')).toBe('../customXml/item2.xml');
    expect(relativeTarget('customXml/item2.xml', 'customXml/itemProps2.xml')).toBe('itemProps2.xml');
    expect(relativeTarget('word/webextensions/taskpanes.xml', 'word/webextensions/webextension1.xml')).toBe('webextension1.xml');
  });
});

describe('content controls in drawn tables, notes and round table rows (#758)', () => {
  const CONTROLS = {
    1: { head: '<w:tag w:val="cell-inline"/>', rest: '<w:text/>' },
    2: { head: '<w:tag w:val="cell-block"/>', rest: '' },
  };
  const tags = (c: Record<string, { head: string }> | undefined) => Object.values(c ?? {}).map((x) => /w:val="([^"]*)"/.exec(x.head)?.[1]).sort();
  const wellFormed = (x: string) => expect(new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);

  it('keeps content controls round a drawn table\'s cell text and paragraphs', async () => {
    // a table drawn here (an ACS table), its first cell's paragraph in a control and a word of it in another
    const table: TableData = {
      cols: [80, 80], head: 1, lines: 'acs',
      rows: [[{ runs: [{ text: 'Yield ' }, { text: '85%', cc: '1' }], paras: [{ cc: '2' }] }, { runs: [{ text: 'Entry' }] }], [{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]],
    };
    const d = newDocument();
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 160, y2: 40, table }] } as never;
    const doc: DocText = { ...d, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents } }, controls: CONTROLS };
    const saved = await writeDocx(doc, deps, 't');
    const body = parts(saved)['word/document.xml'];
    wellFormed(body);
    expect(body).toMatch(/<w:tc>(?:(?!<\/w:tc>).)*<w:sdt><w:sdtPr><w:tag w:val="cell-block"\/>(?:(?!<\/w:tc>).)*<w:tag w:val="cell-inline"\/>(?:(?!<\/w:sdtContent>).)*85%/s);
    // read back: still the drawn table (its mark found inside the control), with both controls
    const { doc: back } = await readDocx(saved, readDeps);
    expect(tags(back.controls)).toEqual(['cell-block', 'cell-inline']);
    const drawn = Object.values(back.objects).find((o) => o.kind === 'drawing');
    const cell = drawn?.kind === 'drawing' ? drawn.contents.shapes[0]?.table?.rows[0][0] : undefined;
    expect(cell?.runs.find((r) => r.text.includes('85%'))?.cc).toBeDefined();
    expect(cell?.paras?.[0]?.cc).toBeDefined();
    expect(parts(await writeDocx(back, deps, 't'))['word/document.xml']).toMatch(/<w:tag w:val="cell-block"\/>(?:(?!<\/w:tc>).)*<w:tag w:val="cell-inline"\/>/s);
  });

  it('keeps content controls round a footnote\'s paragraphs and text', async () => {
    const d = newDocument();
    const note = { kind: 'note' as const, runs: [{ text: 'See ' }, { text: 'Example Lab', cc: '1' }, { text: '\n' }, { text: 'Second line' }], paras: [{}, { cc: '2' }] };
    const doc: DocText = { ...d, runs: [{ text: 'Body' }, objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: note }, controls: CONTROLS };
    const saved = await writeDocx(doc, deps, 't');
    const notes = parts(saved)['word/footnotes.xml'];
    wellFormed(notes);
    expect(notes).toMatch(/<w:tag w:val="cell-inline"\/>(?:(?!<\/w:sdtContent>).)*Example Lab/s);
    expect(notes).toMatch(/<w:sdt><w:sdtPr><w:tag w:val="cell-block"\/>(?:(?!<\/w:sdtContent>).)*<w:p>(?:(?!<\/w:sdtContent>).)*Second line/s);
    const { doc: back } = await readDocx(saved, readDeps);
    expect(tags(back.controls)).toEqual(['cell-block', 'cell-inline']);
  });

  it('reads the rows and cells inside content controls round table rows and cells, and says the controls were left out', async () => {
    const tc = (t: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
    const sdt = (tag: string, inner: string) => `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="5"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
    const table = '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'
      + `<w:tr>${tc('A1')}${sdt('cell', tc('B1'))}</w:tr>${sdt('row', `<w:tr>${tc('A2')}${tc('B2')}</w:tr>`)}</w:tbl>`;
    const files: Record<string, string> = {
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>',
      '_rels/.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`,
      'word/document.xml': `<?xml version="1.0"?><w:document ${W}><w:body>${table}<w:p/><w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`,
    };
    const { doc, warnings } = await readDocx(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, u8(v)]))), readDeps);
    const t = Object.values(doc.objects).find((o) => o.kind === 'table');
    expect(t?.kind === 'table' && t.table.rows.map((row) => row.map((c) => c.runs.map((r) => r.text).join('')))).toEqual([['A1', 'B1'], ['A2', 'B2']]);
    expect(warnings.join(' ')).toMatch(/Content controls around whole table rows or cells were left out/);
  });
});

/** A package with a custom XML part and a custom property added, as a document-management system would. */
function withOthers(bytes: Uint8Array, main: string): Uint8Array {
  const files = unzipSync(bytes);
  const text = (k: string) => strFromU8(files[k]);
  const relsPath = main.replace(/([^/]+)$/, '_rels/$1.rels');
  files[relsPath] = u8(text(relsPath).replace('</Relationships>', `<Relationship Id="rIdKeep" Type="${R}customXml" Target="../customXml/item9.xml"/></Relationships>`));
  files['customXml/item9.xml'] = u8(OTHER_XML);
  files['customXml/_rels/item9.xml.rels'] = u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}customXmlProps" Target="itemProps9.xml"/></Relationships>`);
  files['customXml/itemProps9.xml'] = u8(props('{11111111-2222-3333-4444-555555555555}', 'http://schemas.microsoft.com/office/2006/metadata/properties'));
  files['_rels/.rels'] = u8(text('_rels/.rels').replace('</Relationships>', `<Relationship Id="rIdCustom" Type="${R}custom-properties" Target="docProps/custom.xml"/></Relationships>`));
  files['docProps/custom.xml'] = u8('<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Client"><vt:lpwstr>Example</vt:lpwstr></property></Properties>');
  return zipSync(files);
}

describe('other programs\u2019 data in PowerPoint and Excel files', () => {
  it('keeps a presentation\u2019s custom XML and custom properties', async () => {
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
    const first = await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: new Doc(), notes: '' }] }, opts);
    const got = readPptx(withOthers(first, 'ppt/presentation.xml'));
    expect(got.kept?.xml?.map((x) => x.xml)).toEqual([OTHER_XML]);
    const out = parts(await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: new Doc(), notes: '' }], kept: got.kept }, opts));
    expect(out['customXml/item1.xml']).toBe(OTHER_XML);
    expect(out['customXml/itemProps1.xml']).toContain('{11111111-2222-3333-4444-555555555555}');
    expect(out['ppt/_rels/presentation.xml.rels']).toContain('../customXml/item1.xml');
    expect(out['docProps/custom.xml']).toContain('name="Client"');
  });

  it('keeps a workbook\u2019s custom XML and custom properties beside its own', async () => {
    const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), async picture() { return PNG; } };
    const first = await writeXlsx(new Workbook(['Sheet1']), pictures);
    const { book } = await readXlsx(withOthers(first, 'xl/workbook.xml'));
    expect(book.kept?.xml?.map((x) => x.xml)).toEqual([OTHER_XML]);
    const out = parts(await writeXlsx(book, pictures));
    expect(out['customXml/item1.xml']).toContain('chemIllustrator');
    expect(out['customXml/item2.xml']).toBe(OTHER_XML);
    expect(out['xl/_rels/workbook.xml.rels']).toContain('../customXml/item2.xml');
    expect(out['docProps/custom.xml']).toContain('name="Client"');
  });
});

describe('a workbook saved here whose application properties are damaged', () => {
  it('opens, with a note', async () => {
    const pictures = { structure: async () => null, picture: async () => null } as unknown as XlsxPictures;
    const wb = new Workbook(['Sheet1']);
    wb.sheet.setInput(0, 0, '12');
    const files = unzipSync(await writeXlsx(wb, pictures));
    files['docProps/app.xml'] = u8('<Properties><Application>');
    const { book, warnings } = await readXlsx(zipSync(files));
    expect(book.sheet.cell(0, 0)?.input).toBe('12');
    expect(warnings.join(' ')).toMatch(/damaged/);
  });
});
