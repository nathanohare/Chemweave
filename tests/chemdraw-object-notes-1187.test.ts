// @vitest-environment jsdom
//
// What reading a ChemDraw object's drawing has to say (an abbreviation whose stereochemistry isn't kept,
// an element list, something not shown yet) is said by every reader of ChemDraw objects: PowerPoint and
// Word files, the command line, a paste from an Office program, and an object opened in a document. Counts
// are added up over the file's objects. The files are built here in code (ECMA-376 Part 1; [MS-CFB]).

import { docMode } from './doc-mode-harness';
import { beforeAll, describe, it, expect } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { readPptx } from '../src/io/pptx-read';
import { readOffice } from '../src/cli/office';
import { chemdrawObject } from '../src/io/ole-object';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { analyse } from '../src/si/si-import';
import { mergeRuns, newPara } from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import { assignStructures } from '../src/si/si-import-structures';
import { dataUrl } from '../src/render/images';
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
    expect(warnings).toContain('Not shown yet from the ChemDraw objects: 1 cross-reference.');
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
  const deps = async (keep = true) => {
    const { ObjectNotes: Notes } = await import('../src/io/chemdraw-object');
    return depsOf(Notes, keep);
  };
  const depsOf = (Notes: typeof import('../src/io/chemdraw-object').ObjectNotes, keep: boolean) => ({ readChemdraw: (...[data, , say]: Parameters<NonNullable<XlsxPictures['readChemdraw']>>) => {
    const { doc, stats } = readCdxml(cdxToCdxml(data));
    const notes = new Notes();
    notes.add(stats);
    say?.(notes);
    return keep ? doc.contents() : null;
  } });

  it('are said once, added up over the workbook', async () => {
    const { warnings } = await readXlsx(await changed(2, LIST), await deps());
    expect(warnings.some((w) => /^2 structure.*changed in another program/.test(w))).toBe(true);
    expect(warnings.filter((w) => /element list/i.test(w))).toEqual([expect.stringMatching(/^2 element lists in the ChemDraw objects are kept/)]);
  });

  it('are not said for an object that stays one', async () => {
    const { warnings } = await readXlsx(await changed(1, LIST), await deps(false));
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

describe('notes about ChemDraw objects made drawings in an open document', () => {
  // (document mode is large: loaded before the tests' own time starts)
  beforeAll(async () => { await import('../src/ui/doc-mode'); }, 60000);
  const picture = (bytes: Uint8Array) => ({ kind: 'picture' as const, src: dataUrl(PNG, 'image/png'), w: 120, h: 60, embed: { prog: PROG, data: dataUrl(bytes, 'application/octet-stream'), part: 'ole' as const, ext: 'bin' } });
  const open = async (objects: Record<number, ReturnType<typeof picture>>) => {
    const flashed: string[] = [];
    const { ObjectNotes: Notes } = await import('../src/io/chemdraw-object');
    const got = await docMode({ objects } as never, {
      flash: (m: string) => { flashed.push(m); },
      chemdrawDrawing: (data: Uint8Array) => {
        const { doc, stats } = readCdxml(cdxToCdxml(data));
        const notes = new Notes();
        notes.add(stats);
        return { contents: doc.contents(), w: 40, notes };
      },
    });
    flashed.length = 0;
    return { ...got, flashed };
  };

  it('are in one message with how many couldn\'t be read, as a second message would take its place', async () => {
    const { dm, f, flashed } = await open({ 1: picture(cdxObject(LOST)), 2: picture(new Uint8Array([1, 2, 3])) });
    dm.convertChemdrawObjects(f);
    expect(f.t.objects[1].kind).toBe('drawing');
    expect(f.t.objects[2].kind).toBe('picture');
    expect(flashed).toHaveLength(1);
    expect(flashed[0]).toMatch(/^1 ChemDraw object couldn't be read and stays unchanged\. .*“Xq”/);
  });

  it('are no message when there is nothing to say', async () => {
    const { dm, f, flashed } = await open({ 1: picture(cdxObject(page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>'))) });
    dm.convertChemdrawObjects(f);
    expect(f.t.objects[1].kind).toBe('drawing');
    expect(flashed).toEqual([]);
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
