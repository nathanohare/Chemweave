// @vitest-environment jsdom
//
// What reading a ChemDraw object's drawing has to say (an abbreviation whose stereochemistry isn't kept,
// an element list, something not shown yet) is said by every reader of ChemDraw objects: PowerPoint and
// Word files, the command line, a paste from an Office program, and an object opened in a document. Counts
// are added up over the file's objects. The files are built here in code (ECMA-376 Part 1; [MS-CFB]).

import { describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { readPptx } from '../src/io/pptx-read';
import { readDocx } from '../src/io/docx-read';
import { readOffice } from '../src/cli/office';
import { chemdrawObject, OLE_REL } from '../src/io/ole-object';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObjectDrawing, pastedElementListNote } from '../src/io/clipboard';
import { Package, NS, REL } from '../src/io/ooxml';
import { deckOfObjects, PNG } from './powerpoint-deck';

const PROG = 'ChemDraw.Document.6.0';
const page = (body: string) => `<?xml version="1.0"?><CDXML BoundingBox="90 75 130 105"><page>${body}</page></CDXML>`;
// (a CDXML node of NodeType ElementList with its ElementList attribute: ChemDraw's CDX/CDXML format documentation, Node_Type and Atom_ElementList)
const LIST = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="ElementList" ElementList="7 8"><t p="114 104"><s font="3" size="10" face="96">[N,O]</s></t></n><b id="3" B="1" E="2"/></fragment>');
// (an abbreviation, a Nickname node, whose inner fragment has a wedged bond at a center marked S)
const LOST = page('<fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8" NodeType="Nickname"><fragment><n id="10" p="112.5 92.8" AS="S"/><n id="11" p="125 100"/><n id="12" p="120 80"/><n id="13" p="100 100" NodeType="ExternalConnectionPoint"/>' +
  '<b id="20" B="13" E="10"/><b id="21" B="10" E="11" Display="WedgeBegin"/><b id="22" B="10" E="12"/></fragment><t p="110 96"><s font="3" size="10" face="96">Xq</s></t></n><b id="3" B="1" E="2"/></fragment>');
// (a cross-reference, which isn't shown here yet)
const REF = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment><crossreference id="9"/>');
const object = (cdxml: string) => chemdrawObject(strToU8(cdxml), PROG);

/** A Word document of these ChemDraw objects, each in a paragraph (ECMA-376 Part 1, 17.3.3.19 object). */
function docxOf(objects: Uint8Array[]): Uint8Array {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', main = 'word/document.xml';
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', REL.officeDocument, main);
  pkg.add('word/media/image1.png', PNG);
  const pic = pkg.relate(main, REL.image, 'media/image1.png');
  const paras = objects.map((bytes, k) => {
    pkg.add(`word/embeddings/oleObject${k + 1}.bin`, bytes);
    const ole = pkg.relate(main, OLE_REL, `embeddings/oleObject${k + 1}.bin`);
    return `<w:p><w:r><w:object w:dxaOrig="2400" w:dyaOrig="1200"><v:shape id="s${k}" style="width:120pt;height:60pt" o:ole=""><v:imagedata r:id="${pic}"/></v:shape><o:OLEObject Type="Embed" ProgID="${PROG}" ShapeID="s${k}" DrawAspect="Content" ObjectID="_${k + 1}" r:id="${ole}"/></w:object></w:r></w:p>`;
  }).join('');
  pkg.add(main, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}" xmlns:r="${NS.r}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><w:body>${paras}<w:sectPr/></w:body></w:document>`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml');
  return pkg.build();
}

describe('notes about ChemDraw objects in a PowerPoint deck', () => {
  it('counts element lists over the deck once, and says they are in its ChemDraw objects', () => {
    const w = readPptx(deckOfObjects([object(LIST), object(LIST), object(LIST)])).warnings.filter((x) => /element list/i.test(x));
    expect(w).toEqual(['3 element lists in the ChemDraw objects are kept as plain labels (a drawing has no list of elements for an atom).']);
    const one = readPptx(deckOfObjects([object(LIST)])).warnings.filter((x) => /element list/i.test(x));
    expect(one).toEqual(['An element list in a ChemDraw object is kept as a plain label (a drawing has no list of elements for an atom).']);
  });

  it('names each abbreviation once', () => {
    const w = readPptx(deckOfObjects([object(LOST), object(LOST)])).warnings.filter((x) => x.includes('“Xq”'));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('in a ChemDraw object has stereochemistry in its group, which isn\'t kept');
    expect(w[0]).not.toContain('this file');
  });
});

describe('notes about ChemDraw objects in a Word document', () => {
  // (the command line makes them drawings on opening, as the app does when one is opened to be changed)
  const read = async (objects: Uint8Array[]) => {
    const warnings: string[] = [];
    const got = await readOffice('a.docx', docxOf(objects), 'a', warnings);
    return { got, warnings };
  };
  const cdx = (cdxml: string) => chemdrawObject(cdxmlToCdx(cdxml), PROG);

  it('are said when the objects become structures, added up over the document', async () => {
    const { got, warnings } = await read([cdx(LIST), cdx(LIST), cdx(LOST), cdx(LOST)]);
    expect(got.filter((d) => d?.doc.atoms.size === 2)).toHaveLength(4);
    expect(warnings.some((w) => w.startsWith('2 element lists in the ChemDraw objects are'))).toBe(true);
    expect(warnings.filter((w) => w.includes('“Xq”'))).toHaveLength(1);
  });

  it('reads an object that holds CDXML text, not CDX, with what isn\'t shown yet said', async () => {
    const { got, warnings } = await read([object(REF)]);
    expect(got.map((d) => d?.doc.atoms.size)).toEqual([2]);
    expect(warnings).toContain('Not shown yet from the ChemDraw objects: 1 cross-reference.');
  });

  it('are not said for an object that stays Word\'s picture', async () => {
    const { readChemdrawObject } = await import('../src/io/chemdraw-object');
    const { warnings } = await readDocx(docxOf([object(LIST)]), { convertChemDraw: true, chemdraw: (data, _s, notes) => { readChemdrawObject(data, notes); return null; } });
    expect(warnings.some((w) => /element list/i.test(w))).toBe(false);
  });
});

describe('notes about a ChemDraw object pasted from an Office program', () => {
  it('say what isn\'t kept or shown, and its element lists once', () => {
    expect(pastedElementListNote(chemdrawObjectDrawing(object(LOST))!)).toContain('“Xq”');
    expect(pastedElementListNote(chemdrawObjectDrawing(object(REF))!)).toBe('Not shown yet from the ChemDraw objects: 1 cross-reference.');
    expect(pastedElementListNote(chemdrawObjectDrawing(object(LIST))!).match(/element list/gi)).toHaveLength(1);
    expect(pastedElementListNote(chemdrawObjectDrawing(object(page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>')))!)).toBe('');
  });
});

describe('notes added up over objects', () => {
  it('say nothing for none, and are not changed by a kind named like an object\'s own key', async () => {
    const { ObjectNotes } = await import('../src/io/chemdraw-object');
    const n = new ObjectNotes();
    expect(n.texts()).toEqual([]);
    n.add({ skipped: { constructor: 1, __proto__: 2 } as never });
    n.join(n);
    expect(n.texts()).toHaveLength(1);
  });
});
