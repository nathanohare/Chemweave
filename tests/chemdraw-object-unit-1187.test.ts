// @vitest-environment jsdom
//
// src/io/chemdraw-object.ts by itself: the notes of the ChemDraw objects read from a file, and an object
// that stays the document's picture. (Apart from chemdraw-object-notes-1187.test.ts, which has to load on
// the code before the fix, where this module doesn't exist.)

import { docMode } from './doc-mode-harness';
import { beforeAll, describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { chemdrawObject } from '../src/io/ole-object';
import { ObjectNotes, readChemdrawObject } from '../src/io/chemdraw-object';
import { factNotes } from '../src/io/chemdraw-notes';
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

describe('notes about ChemDraw objects made drawings in an open document', () => {
  // (document mode is large: loaded before the tests' own time starts)
  beforeAll(async () => { await import('../src/ui/doc-mode'); }, 60000);
  const picture = (bytes: Uint8Array) => ({ kind: 'picture' as const, src: dataUrl(PNG, 'image/png'), w: 120, h: 60, embed: { prog: PROG, data: dataUrl(bytes, 'application/octet-stream'), part: 'ole' as const, ext: 'bin' } });
  const open = async (objects: Record<number, ReturnType<typeof picture>>) => {
    const flashed: string[] = [];
    const got = await docMode({ objects } as never, {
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
