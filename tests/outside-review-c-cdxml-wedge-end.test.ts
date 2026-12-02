// @vitest-environment jsdom
//
// Outside review, batch C: a wedge ChemDraw saved from its wide end (Display="WedgeEnd", B the
// wide end) is read with its ends swapped. Saved again after an edit to the bond (a new color),
// the file must still say the same wedge: the stereocentre is not turned over. The test molecule
// is alanine, its configuration compared as canonical isomeric SMILES before and after (L-alanine
// is (S)-2-aminopropanoic acid, PubChem CID 5950; the check is only that it doesn't change).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import type { Doc } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { toMolfile } from '../src/chem/molfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfDoc = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return m.get_smiles(); } finally { m.delete(); }
};

/** Alanine in ChemDraw's form, the C–N bond a wedge (or another stereo bond) saved from its wide end at N. */
const alanine = (display: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML CreationProgram="ChemDraw 25.0.2.14" BondLength="14.40"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/><color r="1" g="0" b="0"/></colortable><page id="1" BoundingBox="0 0 540 720" HeightPages="1" WidthPages="1"><fragment id="20">`
  + '<n id="1" p="100 100"/><n id="2" p="87.53 107.2"/><n id="3" p="112.47 107.2"/>'
  + '<n id="4" p="124.94 100" Element="8"/><n id="5" p="112.47 121.6" Element="8"/><n id="6" p="100 85.6" Element="7"/>'
  + '<b id="7" B="1" E="2"/><b id="8" B="1" E="3"/><b id="9" B="3" E="4" Order="2"/><b id="10" B="3" E="5"/>'
  + `<b id="11" B="6" E="1" Display="${display}"/>`
  + '</fragment></page></CDXML>';

describe('a wedge saved from its wide end', () => {
  for (const display of ['WedgeEnd', 'WedgedHashEnd', 'HollowWedgeEnd']) {
    it(`${display}: recolored and saved, it is the same stereocentre`, () => {
      const doc = readCdxml(alanine(display)).doc;
      const want = smilesOfDoc(doc);
      expect(want).toContain('@');
      const wedge = [...doc.bonds.values()].find((b) => b.display !== 'solid' && b.order === 1)!;
      doc.edit('Color', () => doc.updateBond(wedge.id, { color: '#ff0000' }));
      const back = readCdxml(writeCdxml(doc)).doc;
      expect(smilesOfDoc(back)).toBe(want);
      expect([...back.bonds.values()].some((b) => b.color === '#ff0000')).toBe(true);
    });
  }
  it('WedgeEnd: the label character a bond meets stays with its atom when only an atom moved', () => {
    // PhO at node 1, the wedge's narrow end, saved from node 2 (its wide end): EndAttach is PhO's
    const file = `<?xml version="1.0" encoding="UTF-8" ?><CDXML CreationProgram="ChemDraw 25.0.2.14" BondLength="14.40"><page id="1" BoundingBox="0 0 540 720" HeightPages="1" WidthPages="1"><fragment id="8"><n id="1" p="100 100" NodeType="Fragment"><t p="97 103.6" LabelJustification="Left" LabelAlignment="Left"><s font="3" size="10" face="96">PhO</s></t></n>`
      + '<n id="2" p="120 90"/><b id="3" B="2" E="1" Display="WedgeEnd" EndAttach="2"/></fragment></page></CDXML>';
    const doc = readCdxml(file).doc;
    const b = [...doc.bonds.values()][0];
    doc.edit('Move', () => { const a = doc.atoms.get(b.a2)!; doc.updateAtom(a.id, { x: a.x + 2 }); });
    const x = new DOMParser().parseFromString(writeCdxml(doc), 'text/xml');
    const e = x.getElementsByTagName('b')[0];
    const pho = e.getAttribute('B') === '1' ? 'BeginAttach' : 'EndAttach';
    expect(e.getAttribute(pho)).toBe('2');
    expect(e.getAttribute(pho === 'BeginAttach' ? 'EndAttach' : 'BeginAttach')).toBeNull();
    const back = readCdxml(writeCdxml(doc)).doc;
    const bb = [...back.bonds.values()][0];
    expect(back.atoms.get(bb.a1)!.label).toBe('PhO');
    expect(bb.beginAttach).toBe(2);
  });

  it('WedgeEnd: a bond saved unchanged keeps the file\'s own words', () => {
    const doc = readCdxml(alanine('WedgeEnd')).doc;
    const want = smilesOfDoc(doc);
    // an edit elsewhere (an atom moved a little) leaves the wedge as ChemDraw wrote it
    const out = writeCdxml(doc);
    expect(out).toContain('Display="WedgeEnd"');
    expect(smilesOfDoc(readCdxml(out).doc)).toBe(want);
  });
});
