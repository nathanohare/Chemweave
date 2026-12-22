// @vitest-environment jsdom
//
// src/io/chemdraw-object.ts by itself: the notes of the ChemDraw objects read from a file, and an object
// that stays the document's picture. (Apart from chemdraw-object-notes-1187.test.ts, which has to load on
// the code before the fix, where this module doesn't exist.)

import { docMode } from './doc-mode-harness';
import { objectRun } from '../src/document/document';
import { beforeAll, describe, it, expect, vi } from 'vitest';
import { strToU8, zlibSync } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { chemdrawObject } from '../src/io/ole-object';
import { ObjectNotes, readChemdrawObject } from '../src/io/chemdraw-object';
import { factNotes } from '../src/io/chemdraw-notes';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader } from '../src/si/ms-read';
import { analyse } from '../src/si/si-import';
import { mergeRuns, newPara } from '../src/si/si-import-read';
import { parseMarkup } from '../src/si/markup';
import * as capped from '../src/io/inflate-capped';
import { cdxToCdxml, cdxmlToCdx } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { dataUrl } from '../src/render/images';
import { PNG } from './powerpoint-deck';
import { docxOf, PROG } from './chemdraw-docx';

const page = (body: string) => `<?xml version="1.0"?><CDXML BoundingBox="90 75 130 105"><page>${body}</page></CDXML>`;
// (a CDXML node of NodeType ElementList with its ElementList attribute: ChemDraw's CDX/CDXML format documentation, Node_Type and Atom_ElementList)
const LIST = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="ElementList" ElementList="7 8"><t p="114 104"><s font="3" size="10" face="96">[N,O]</s></t></n><b id="3" B="1" E="2"/></fragment>');
// (an abbreviation, a Nickname node, whose inner fragment has a wedged bond at a center marked S)
const LOST = page('<fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8" NodeType="Nickname"><fragment><n id="10" p="112.5 92.8" AS="S"/><n id="11" p="125 100"/><n id="12" p="120 80"/><n id="13" p="100 100" NodeType="ExternalConnectionPoint"/>' +
  '<b id="20" B="13" E="10"/><b id="21" B="10" E="11" Display="WedgeBegin"/><b id="22" B="10" E="12"/></fragment><t p="110 96"><s font="3" size="10" face="96">Xq</s></t></n><b id="3" B="1" E="2"/></fragment>');
const cdxObject = (cdxml: string) => chemdrawObject(cdxmlToCdx(cdxml), PROG);

describe('notes added up over objects', () => {
  it('are not said for an object that stays Word\'s picture', async () => {
    const { warnings } = await readDocx(docxOf([chemdrawObject(strToU8(LIST), PROG)]), { convertChemDraw: true, chemdraw: (data, _s, notes) => { readChemdrawObject(data, notes); return null; } });
    expect(warnings.some((w) => /element list/i.test(w))).toBe(false);
  });

  it('speak of one object for one thing, and of the objects for several', () => {
    const one = factNotes({ highOrders: 1, overPictures: 1 }, 'objects').join(' '), two = factNotes({ highOrders: 2, overPictures: 2 }, 'objects').join(' ');
    expect(one).toContain('saved back as its ChemDraw object had it while unchanged');
    expect(one).toContain("the object's pictures together");
    expect(two).toContain('saved back as their ChemDraw objects had them while unchanged');
    expect(two).toContain("an object's pictures together");
    expect(two).not.toMatch(/its ChemDraw object\b/);
    expect(factNotes({ highOrders: 2 }).join(' ')).toContain('saved back as the file had them');
  });

  it('say nothing for none, and are not changed by a kind named like an object\'s own key', () => {
    const n = new ObjectNotes();
    expect(n.texts()).toEqual([]);
    n.add({ skipped: { constructor: 1, __proto__: 2 } as never });
    n.join(n);
    expect(n.texts()).toHaveLength(1);
  });
});

describe('notes that speak of the objects by how many there are', () => {
  const noted = (...objects: string[]) => { const n = new ObjectNotes(); for (const x of objects) readChemdrawObject(strToU8(x), n); return n; };
  const REFS = page('<crossreference id="9"/><crossreference id="10"/>');
  const LISTS = page(['100', '200'].map((y, i) => `<fragment><n id="${i}1" p="100 ${y}"/><n id="${i}2" p="114 ${y}" NodeType="ElementList" ElementList="7 8"><t p="114 ${y}"><s font="3" size="10" face="96">[N,O]</s></t></n><b id="${i}3" B="${i}1" E="${i}2"/></fragment>`).join(''));

  it('say "a ChemDraw object" for several things in one object', () => {
    expect(noted(REFS).texts()).toEqual(['Not shown yet from a ChemDraw object: 2 cross-references.']);
    expect(noted(LISTS).texts()[0]).toMatch(/^2 element lists in a ChemDraw object are kept/);
    expect(noted(REFS, REFS).texts()).toEqual(['Not shown yet from the ChemDraw objects: 4 cross-references.']);
    const both = noted(REFS);
    both.join(noted(REFS));
    expect(both.texts()).toEqual(['Not shown yet from the ChemDraw objects: 4 cross-references.']);
  });

  it('call the app by its name', () => {
    for (const of of ['file', 'objects', 'si'] as const) expect(factNotes({ movedVariable: 1 }, of)[0]).toContain('which is where Chemweave keeps it');
  });
});

describe('the data of a ChemDraw object', () => {
  const ETHANE = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>');
  it('is read as CDX without its 28-byte file header', () => {
    const cdx = cdxmlToCdx(ETHANE);
    expect(new TextDecoder().decode(cdx.subarray(0, 8))).toBe('VjCD0100');
    expect(readChemdrawObject(cdx.subarray(28)).doc.atoms.size).toBe(2);
  });
  it('is read as CDXML text after a byte order mark and space', () => {
    expect(readChemdrawObject(strToU8(`\ufeff\r\n ${ETHANE.replace(/^<\?.*?\?>/, '')}`)).doc.atoms.size).toBe(2);
  });
  it('gives its CDXML without the padding after it', () => {
    const { text } = readChemdrawObject(strToU8(ETHANE + '\0'.repeat(64)));
    expect(text).toBe(ETHANE);
  });
  it('can\'t be read when it is empty, zeros or something else', () => {
    for (const bytes of [new Uint8Array(0), new Uint8Array(64), new Uint8Array([1, 2, 3]), strToU8('not a drawing')]) expect(() => readChemdrawObject(bytes)).toThrow();
  });
});

describe('ChemDraw objects in an SI being imported', () => {
  beforeAll(() => loadCdxmlReader(), 60000);
  const planOf = (cdx: Uint8Array) => {
    const plan = analyse([newPara(mergeRuns(parseMarkup('**Example (3a).** Colorless oil (10 mg, 50%).')[0].runs))]);
    plan.objects = [{ kind: 'chemdraw', prog: PROG, name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx }];
    plan.own_objects = plan.compounds.map(() => plan.objects);
    return plan;
  };
  const tools = { facts: async (ms: string[]) => ms.map(() => null), molfileOf: cdxmlMolfile };
  const bond = (order: string) => page(`<fragment BoundingBox="100 95 114 105"><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2" Order="${order}"/></fragment>`);
  const bondType = (mol: string) => Number(mol.split('\n').find((l) => /^ {2}1 {2}2/.test(l))!.slice(6, 9));

  it('say that a bond order isn\'t kept, as the structure doesn\'t keep it', async () => {
    // (CTfile Formats, BIOVIA 2020, bond block: types 1, 2 and 3 are single, double and triple; there is none above for a bond this strong)
    for (const [order, type] of [['2.5', 2], ['3.5', 3], ['6', 1]] as const) {
      const plan = planOf(cdxmlToCdx(bond(order)));
      await assignStructures(plan, tools);
      expect(bondType(plan.compounds[0].structure)).toBe(type);
      const said = plan.warnings.filter((w) => /2\.5 to 6/.test(w));
      expect(said).toEqual(['A bond in a ChemDraw object has an order an imported structure can\'t keep (2.5 to 6): it comes in as a single, double or triple bond. Check it on the compound\'s page.']);
    }
  });

  it('say that an abbreviation\'s stereochemistry isn\'t kept, and nothing of CDXML files', () => {
    const [said] = factNotes({ stereoNicknames: ['Xq'] }, 'si');
    expect(said).toContain("which an imported structure doesn't keep");
    expect(said).not.toContain('CDXML');
  });

  it('are read without unpacking their pictures', async () => {
    const hex = [...zlibSync(new Uint8Array(4096))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const drawing = strToU8(bond('2').replace('</page>', `<embeddedobject id="9" BoundingBox="0 0 50 50" CompressedEnhancedMetafile="${hex}"/></page>`));
    const unpack = vi.spyOn(capped, 'inflateCapped');
    try {
      readChemdrawObject(drawing);
      expect(unpack).toHaveBeenCalled();
      unpack.mockClear();
      const plan = planOf(drawing);
      await assignStructures(plan, tools);
      expect(plan.compounds[0].structure).toContain('V2000');
      expect(unpack).not.toHaveBeenCalled();
    } finally { unpack.mockRestore(); }
  });
});

describe('notes about ChemDraw objects made drawings in an open document', () => {
  // (document mode is large: loaded before the tests' own time starts)
  beforeAll(async () => { await import('../src/ui/doc-mode'); }, 60000);
  const picture = (bytes: Uint8Array) => ({ kind: 'picture' as const, src: dataUrl(PNG, 'image/png'), w: 120, h: 60, embed: { prog: PROG, data: dataUrl(bytes, 'application/octet-stream'), part: 'ole' as const, ext: 'bin' } });
  // (each object is in the text, but those in `deleted`)
  const open = async (objects: Record<number, ReturnType<typeof picture>>, deleted: number[] = []) => {
    const flashed: string[] = [];
    const got = await docMode({ objects, runs: [{ text: 'Text ' }, ...Object.keys(objects).map(Number).filter((id) => !deleted.includes(id)).map((id) => objectRun(id, {}))] } as never, {
      flash: (m: string) => { flashed.push(m); },
      chemdrawDrawing: (data: Uint8Array) => {
        const { doc, stats } = readCdxml(cdxToCdxml(data));
        const notes = new ObjectNotes();
        notes.add(stats);
        return { contents: doc.contents(), w: 40, notes };
      },
    });
    flashed.length = 0;
    return { ...got, flashed };
  };

  it('are given to the save with how many couldn\'t be read, as its message would take the place of one of their own', async () => {
    const { dm, f, flashed } = await open({ 1: picture(cdxObject(LOST)), 2: picture(new Uint8Array([1, 2, 3])) });
    const said = dm.convertChemdrawObjects(f);
    expect(f.t.objects[1].kind).toBe('drawing');
    expect(f.t.objects[2].kind).toBe('picture');
    expect(said.join(' ')).toMatch(/^1 ChemDraw object couldn't be read and stays unchanged\. .*“Xq”/);
    expect(flashed).toEqual([]);
  });

  it('are not one that was deleted from the text', async () => {
    const { dm, f } = await open({ 1: picture(new Uint8Array([1, 2, 3])) }, [1]);
    expect(dm.convertChemdrawObjects(f)).toEqual([]);
  });

  it('are no message when there is nothing to say', async () => {
    const { dm, f, flashed } = await open({ 1: picture(cdxObject(page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100"/><b id="3" B="1" E="2"/></fragment>'))) });
    expect(dm.convertChemdrawObjects(f)).toEqual([]);
    expect(f.t.objects[1].kind).toBe('drawing');
    expect(flashed).toEqual([]);
  });
});
