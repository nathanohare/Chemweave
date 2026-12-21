// @vitest-environment jsdom
//
// src/io/chemdraw-object.ts by itself: the notes of the ChemDraw objects read from a file, and an object
// that stays the document's picture. (Apart from chemdraw-object-notes-1187.test.ts, which has to load on
// the code before the fix, where this module doesn't exist.)

import { describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { readDocx } from '../src/io/docx-read';
import { chemdrawObject } from '../src/io/ole-object';
import { ObjectNotes, readChemdrawObject } from '../src/io/chemdraw-object';
import { factNotes } from '../src/io/chemdraw-notes';
import { docxOf, PROG } from './chemdraw-docx';

const page = (body: string) => `<?xml version="1.0"?><CDXML BoundingBox="90 75 130 105"><page>${body}</page></CDXML>`;
// (a CDXML node of NodeType ElementList with its ElementList attribute: ChemDraw's CDX/CDXML format documentation, Node_Type and Atom_ElementList)
const LIST = page('<fragment><n id="1" p="100 100"/><n id="2" p="114 100" NodeType="ElementList" ElementList="7 8"><t p="114 104"><s font="3" size="10" face="96">[N,O]</s></t></n><b id="3" B="1" E="2"/></fragment>');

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
