// @vitest-environment jsdom
//
// CDX colours and oval types through a round trip (CDXML to CDX and back, and our own save read
// again). The rules are from the CDX format documentation and Revvity's ChemDraw library source
// (github.com/Glysade/chemdraw v1.0.14, BSD 3-Clause; file named at each test):
// - a CDX colour table (kCDXProp_ColorTable, 0x0300) is a count, then red, green and blue for each
//   colour as unsigned 16-bit numbers from 0 to 65535, so an 8-bit channel v is v x 65535 / 255 =
//   v x 257 (127 is 0x7F7F);
// - ChemDraw's CDXML reader takes a colour-table channel as value x 255 rounded down
//   (CDXMLParser.cpp), so a written channel must not fall below v / 255;
// - an oval's type (kCDXProp_Oval_Type, 0x0A04) is bits: Circle 1, Shaded 2, Filled 4, Dashed 8,
//   Bold 16, Shadowed 32 (CDXGraphic.cpp), with no name for 0.

import { describe, it, expect } from 'vitest';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

// (colour 4 is the table's third entry: 0 and 1 are black and white, then white and black again)
const doc = (colors: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8" ?><CDXML LabelFont="3" LabelSize="10" LabelFace="96" CaptionFont="3" CaptionSize="10">` +
  `<colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/>${colors}</colortable>` +
  `<fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 540 720">${body}</page></CDXML>`;
const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement;
const round = (xml: string) => parse(cdxToCdxml(cdxmlToCdx(xml)));
const first = (root: Element, name: string) => root.getElementsByTagName(name)[0];

/** The colour table's 16-bit values in CDX bytes (its count left out). */
function colorTable(cdx: Uint8Array): number[] {
  for (let i = 28; i + 4 <= cdx.length; i++) {
    if (cdx[i] !== 0x00 || cdx[i + 1] !== 0x03) continue;
    const n = cdx[i + 2] | (cdx[i + 3] << 8);
    // (the length must be the count's: two bytes, then six for each colour)
    if (n < 2 || i + 4 + n > cdx.length || n !== 2 + 6 * (cdx[i + 4] | (cdx[i + 5] << 8))) continue;
    const v = new DataView(cdx.buffer, cdx.byteOffset + i + 4, n);
    return Array.from({ length: (n - 2) / 2 }, (_, k) => v.getUint16(2 + k * 2, true));
  }
  return [];
}

/** Each colour in a CDXML colour table as ChemDraw reads it: every channel x 255, rounded down. */
const asChemDrawReads = (root: Element) =>
  [...first(root, 'colortable').getElementsByTagName('color')].map((c) => ['r', 'g', 'b'].map((k) => Math.floor(Number(c.getAttribute(k)) * 255)));

describe('CDX colours keep their shade', () => {
  it('writes every 8-bit channel so ChemDraw reads the same value back, in CDXML and in CDX', () => {
    const d = new Doc();
    d.edit('atoms', () => { for (let v = 1; v < 255; v++) d.addAtom(v * 20, 100, 6, { color: '#' + [v, 64, 204].map((x) => x.toString(16).padStart(2, '0')).join('') }); });
    const xml = writeCdxml(d, { cdx: true });
    const read = asChemDrawReads(parse(xml)).slice(2); // after white and black
    expect(read).toEqual(Array.from({ length: 254 }, (_, i) => [i + 1, 64, 204]));
    // and in CDX, v x 257: 127 is 0x7F7F, 64 is 0x4040, 204 is 0xCCCC
    const table = colorTable(cdxmlToCdx(xml)).slice(6);
    expect(table).toEqual(Array.from({ length: 254 }, (_, i) => [(i + 1) * 257, 64 * 257, 204 * 257]).flat());
  });

  it('copies back a pasted ChemDraw colour (0x7F7F 0x4040 0xCCCC) in the same shade', () => {
    // a ChemDraw CDX colour table entry for rgb(127, 64, 204)
    const pasted = cdxmlToCdx(doc('<color r="0.498039" g="0.25098" b="0.8"/>', '<fragment id="2"><n id="3" p="100 100" color="4"/></fragment>'));
    expect(colorTable(pasted).slice(6)).toEqual([0x7f7f, 0x4040, 0xcccc]);
    const { doc: d } = readCdxml(cdxToCdxml(pasted));
    const atom = [...d.atoms.values()][0];
    expect(atom.color).toBe('#7f40cc');
    // copied again as a new drawing (a copied selection has no file behind it)
    d.source = null;
    const xml = writeCdxml(d, { cdx: true });
    expect(asChemDrawReads(parse(xml))).toContainEqual([127, 64, 204]);
    const back = cdxmlToCdx(xml);
    expect(colorTable(back)).toEqual(expect.arrayContaining([0x7f7f, 0x4040, 0xcccc]));
    expect([...readCdxml(cdxToCdxml(back)).doc.atoms.values()][0].color).toBe('#7f40cc');
  });
});

describe('CDX oval types with Plain', () => {
  const oval = (type: string) => `<graphic id="2" GraphicType="Oval" Center3D="50 50 0" MajorAxisEnd3D="60 50 0" MinorAxisEnd3D="50 55 0" OvalType="${type}"/>`;

  it('keeps the other words of an OvalType that includes Plain (Plain adds no bit; Plain alone is in cdx-revvity-library.test.ts)', () => {
    // Dashed is 8, Dashed Bold 8 + 16 = 24
    for (const [type, want] of [['Plain Dashed', 'Dashed'], ['Dashed Plain Bold', 'Dashed Bold']]) {
      const cdx = cdxmlToCdx(doc('', oval(type)));
      const at = cdx.findIndex((x, i) => i >= 28 && x === 0x04 && cdx[i + 1] === 0x0a && cdx[i + 2] === 2 && cdx[i + 3] === 0);
      expect(at).toBeGreaterThan(0);
      expect(cdx[at + 4] | (cdx[at + 5] << 8)).toBe(want === 'Dashed' ? 8 : 24);
      expect(first(round(doc('', oval(type))), 'graphic').getAttribute('OvalType')).toBe(want);
    }
  });
});
