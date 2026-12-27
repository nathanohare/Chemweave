// @vitest-environment jsdom
//
// What reading a ChemDraw object's drawing has to say (an abbreviation whose stereochemistry isn't kept,
// an element list, something not shown yet) is said by every reader of ChemDraw objects: PowerPoint and
// Word files, the command line, a paste from an Office program, and an object opened in a document. Counts
// are added up over the file's objects. The files are built here in code (ECMA-376 Part 1; [MS-CFB]).

import { beforeAll, describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readPptx } from '../src/io/pptx-read';
import { readOffice } from '../src/cli/office';
import { chemdrawObject } from '../src/io/ole-object';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { Doc } from '../src/model';
import { newDocument, objectRun } from '../src/document/document';
import { writeDocx } from '../src/io/docx';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { analyse } from '../src/si/si-import';
import { mergeRuns, newPara } from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader } from '../src/si/ms-read';
import { chemdrawObjectDrawing, pastedElementListNote } from '../src/io/clipboard';
import { deckOfObjects, PNG } from './powerpoint-deck';
import { docxOf, PROG } from './chemdraw-docx';

const page = (body: string) => `<?xml version="1.0"?><CDXML BoundingBox="90 75 130 105"><page>${body}</page></CDXML>`;
// (a CDXML node of NodeType ElementList with its ElementList attribute: ChemDraw's CDX/CDXML format documentation, Node_Type and Atom_ElementList)
const LIST = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="ElementList" ElementList="7 8"><t p="114 104"><s font="3" size="10" face="96">[N,O]</s></t></n><b id="3" B="1" E="2"/></fragment>');
// (an abbreviation, a Nickname node, whose inner fragment has a wedged bond at a center marked S)
const LOST = page('<fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8" NodeType="Nickname"><fragment><n id="10" p="112.5 92.8" AS="S"/><n id="11" p="125 100"/><n id="12" p="120 80"/><n id="13" p="100 100" NodeType="ExternalConnectionPoint"/>' +
  '<b id="20" B="13" E="10"/><b id="21" B="10" E="11" Display="WedgeBegin"/><b id="22" B="10" E="12"/></fragment><t p="110 96"><s font="3" size="10" face="96">Xq</s></t></n><b id="3" B="1" E="2"/></fragment>');
// (a cross-reference, which isn't shown here yet)
const REF = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment><crossreference id="9"/>');
const object = (cdxml: string) => chemdrawObject(strToU8(cdxml), PROG);
const cdxObject = (cdxml: string) => chemdrawObject(cdxmlToCdx(cdxml), PROG);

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
    expect(warnings).toContain('Not shown yet from a ChemDraw object: 1 cross-reference.');
  });
});

describe('notes about a ChemDraw object put in a cell of a table made here', () => {
  it('are not said: only that it was left out', async () => {
    // (a drawn table saved here, then a ChemDraw object pasted into its cell in Word)
    const t = newDocument();
const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 180, y2: 40, table: { cols: [90, 90], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }]], head: 0, lines: 'acs' } }); });
    t.objects[1] = { kind: 'drawing', contents: d.contents() };
    t.runs = [objectRun(1, t.style)];
    t.paras = [{}];
    const ours = unzipSync(await writeDocx(t, { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } }));
    const word = unzipSync(docxOf([cdxObject(LOST)]));
    const main = 'word/document.xml', rels = 'word/_rels/document.xml.rels';
    const object = /<w:r><w:object[\s\S]*?<\/w:object><\/w:r>/.exec(strFromU8(word[main]))![0].replace(/r:id="/g, 'r:id="ole');
    const put = (part: string, from: string, to: string) => { const x = strFromU8(ours[part]); expect(x).toContain(from); ours[part] = strToU8(x.replace(from, to)); };
    put(main, '</w:tc>', `<w:p xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">${object}</w:p></w:tc>`);
    put(rels, '</Relationships>', [...strFromU8(word[rels]).matchAll(/<Relationship [^>]*>/g)].map((m) => m[0].replace('Id="', 'Id="ole').replace('media/image1', 'media/ole1')).join('') + '</Relationships>');
    ours['word/media/ole1.png'] = PNG;
    ours['word/embeddings/oleObject1.bin'] = word['word/embeddings/oleObject1.bin'];
    const warnings: string[] = [];
    await readOffice('a.docx', zipSync(ours), 'a', warnings);
    expect(warnings).toContain('Pictures and structures inside table cells were left out.');
    expect(warnings.filter((w) => w.includes('“Xq”'))).toEqual([]);
  });
});

describe('notes about ChemDraw objects changed from Excel', () => {
  /** A workbook with a structure in each of `n` cells, saved as ChemDraw objects, each then changed in ChemDraw to `cdxml`. */
  const changed = async (n: number, cdxml: string) => {
    const wb = new Workbook();
    const atom = { atoms: [{ id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label: 'CH4' } as never], bonds: [], captions: [], arrows: [], shapes: [] };
    for (let r = 0; r < n; r++) wb.sheets[0].setCell(r, 1, { structure: makeStructure(atom) });
    const cdx = cdxmlToCdx(page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>'));
    const parts = unzipSync(await writeXlsx(wb, { box: () => ({ w: 30, h: 20 }), picture: async () => PNG, chemdrawObjects: true, chemdraw: () => ({ cdx, emf: new Uint8Array(100), w: 30, h: 20 }) }));
    for (const p of Object.keys(parts)) if (/^xl\/embeddings\/oleObject\d+\.bin$/.test(p)) parts[p] = chemdrawObject(cdxmlToCdx(cdxml), PROG);
    return zipSync(parts);
  };
  /** The app's reader, as far as the workbook's goes: a drawing, with notes that count its element lists. */
  const deps = (keep = true) => ({ readChemdraw: (...[data, , say]: Parameters<NonNullable<XlsxPictures['readChemdraw']>>) => {
    const { doc, stats } = readCdxml(cdxToCdxml(data));
    const notesOf = (n: number) => ({ count: () => n, copy: () => notesOf(n), join(more: { count(): number }) { n += more.count(); }, texts: () => [`${n} element lists`] });
    say?.(notesOf(stats.elementLists ?? 0) as never);
    return keep ? doc.contents() : null;
  } });

  it('are said once, added up over the workbook', async () => {
    const { warnings } = await readXlsx(await changed(2, LIST), deps());
    expect(warnings.some((w) => /^2 structure.*changed in another program/.test(w))).toBe(true);
    expect(warnings.filter((w) => /element list/i.test(w))).toEqual(['2 element lists']);
  });

  it('are not said for an object that stays one', async () => {
    const { warnings } = await readXlsx(await changed(1, LIST), deps(false));
    expect(warnings.some((w) => /element list/i.test(w))).toBe(false);
  });
});

describe('notes about ChemDraw objects in an SI being imported', () => {
  const planOf = async (...drawings: string[]) => {
    const plan = analyse([newPara(mergeRuns(parseMarkup('**Ethane (3a).** Colorless oil (10 mg, 50%).')[0].runs))]);
    const objects = drawings.map((d) => ({ kind: 'chemdraw' as const, prog: PROG, name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx: cdxmlToCdx(d) }));
    plan.objects = objects;
    plan.own_objects = plan.compounds.map(() => objects);
    await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: () => 'mol' });
    return plan;
  };

  it('are said in the review window: an abbreviation\'s stereochemistry that isn\'t kept', async () => {
    const plan = await planOf(LOST, LOST);
    expect(plan.warnings.filter((w) => w.includes('“Xq”'))).toHaveLength(1);
    expect(plan.compounds[0].cid).toBe('3a');
  });

  it('leave out element lists, which are said with their compound, and what is no part of a structure', async () => {
    const said = (await planOf(LIST, REF)).warnings;
    expect(said.filter((w) => /element list|not shown yet/i.test(w))).toEqual([]);
  });
});

describe('the structure in a ChemDraw object of an SI being imported', () => {
  beforeAll(() => loadCdxmlReader(), 60000);
  const ETHENE = page('<fragment BoundingBox="100 95 114 105"><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2" Order="2"/></fragment>');
  const structureOf = async (cdx: Uint8Array) => {
    const plan = analyse([newPara(mergeRuns(parseMarkup('**Ethene (3a).** Gas (10 mg, 50%).')[0].runs))]);
    plan.objects = [{ kind: 'chemdraw' as const, prog: PROG, name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx }];
    plan.own_objects = plan.compounds.map(() => plan.objects);
    await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: cdxmlMolfile });
    return plan.compounds[0].structure;
  };

  it('is taken where the object holds CDXML text, also with padding after it', async () => {
    for (const data of [strToU8(ETHENE), strToU8(ETHENE + '\0'.repeat(100))]) expect(await structureOf(data)).toMatch(/^ {2}1 {2}2 {2}2 /m);
  });

  it('is taken from CDX with no file header', async () => {
    expect(await structureOf(cdxmlToCdx(ETHENE).subarray(28))).toMatch(/^ {2}1 {2}2 {2}2 /m);
  });
});

describe('notes about a ChemDraw object pasted from an Office program', () => {
  it('say what isn\'t kept or shown, and its element lists once', () => {
    expect(pastedElementListNote(chemdrawObjectDrawing(object(LOST))!)).toContain('“Xq”');
    expect(pastedElementListNote(chemdrawObjectDrawing(object(REF))!)).toBe('Not shown yet from a ChemDraw object: 1 cross-reference.');
    expect(pastedElementListNote(chemdrawObjectDrawing(object(LIST))!).match(/element list/gi)).toHaveLength(1);
    expect(pastedElementListNote(chemdrawObjectDrawing(object(page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>')))!)).toBe('');
  });
});
