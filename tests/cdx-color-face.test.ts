// @vitest-environment jsdom
//
// CDX colours and oval types through a round trip (CDXML to CDX and back, and our own save read
// again). The rules are from the CDX format documentation and from Revvity's ChemDraw library
// source (github.com/Glysade/chemdraw v1.0.14, BSD 3-Clause), whose file is named beside each rule
// taken from it:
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
    // every value 0 to 255 in each of red, green and blue: rgb(v, 255 - v, v)
    const want = Array.from({ length: 256 }, (_, v) => [v, 255 - v, v]);
    d.edit('atoms', () => { for (const [i, c] of want.entries()) d.addAtom(i * 20, 100, 6, { color: '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('') }); });
    const xml = writeCdxml(d, { cdx: true });
    const read = asChemDrawReads(parse(xml)).slice(2); // after white and black
    expect(read).toEqual(want);
    // and in CDX, v x 257: 127 is 0x7F7F, 128 is 0x8080
    const table = colorTable(cdxmlToCdx(xml)).slice(6);
    expect(table).toEqual(want.flat().map((v) => v * 257));
  });

  it('copies back a pasted colour (0x7F7F 0x4040 0xCCCC) in the same shade', () => {
    // rgb(127, 64, 204) written as ChemDraw writes a colour (built here, six decimals)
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

describe('CDX colours saved by earlier versions', () => {
  it('sends a four-decimal colour-table entry to CDX on the 8-bit grid (0.4980 is 127, 0x7F7F)', () => {
    // as Chemweave wrote rgb(127, 64, 204) before six decimals: 127 / 255, 64 / 255 and 204 / 255 to four
    const cdx = cdxmlToCdx(doc('<color r="0.4980" g="0.2510" b="0.8000"/>', '<fragment id="2"><n id="3" p="100 100" color="4"/></fragment>'));
    expect(colorTable(cdx).slice(6)).toEqual([0x7f7f, 0x4040, 0xcccc]);
  });

  it('leaves an opened file\'s own colour-table entries as saved, and adds a new colour with six decimals', () => {
    const file = doc('<color r="0.4980" g="0.2510" b="0.8000"/>', '<fragment id="2"><n id="3" p="100 100" color="4"/></fragment>');
    const { doc: d } = readCdxml(file);
    const atom = [...d.atoms.values()][0];
    d.edit('colour', () => d.addAtom(130, 100, 6, { color: '#7f40cd' }));
    const xml = writeCdxml(d);
    expect(xml).toContain('<color r="0.4980" g="0.2510" b="0.8000"/>');
    expect(asChemDrawReads(parse(xml))).toContainEqual([127, 64, 205]);
    expect(atom.color).toBe('#7f40cc');
  });

  it('keeps a colour off the 8-bit grid to its 16 bits (0x8000 is not 0x8080)', () => {
    // 0x8000 / 65535, to six decimals rounded up as cdx.ts reads it
    const cdx = cdxmlToCdx(doc('<color r="0.500008" g="0" b="1"/>', ''));
    expect(colorTable(cdx).slice(6)).toEqual([0x8000, 0, 0xffff]);
  });

  it('keeps 16-bit colours one to three steps off the 8-bit grid (0x7F80, 0x7F7E, 0x0001, 0xFFFE) through a CDX round trip', () => {
    // each value / 65535 to six decimals, as cdx.ts writes a CDX colour into CDXML
    const cdx = cdxmlToCdx(doc('<color r="0.498055" g="0.498024" b="0.000016"/><color r="0.999985" g="0.502007" b="0.000046"/>', ''));
    const want = [0x7f80, 0x7f7e, 0x0001, 0xfffe, 0x8080 + 3, 0x0003];
    expect(colorTable(cdx).slice(6)).toEqual(want);
    expect(colorTable(cdxmlToCdx(cdxToCdxml(cdx))).slice(6)).toEqual(want);
  });
});

describe('CDX colours through CDXML and back (outside reviews of #923)', () => {
  it('brings back every 16-bit channel value, 0 to 65535, the same through CDX to CDXML to CDX', () => {
    // in three tables (one CDX property holds up to 65534 bytes: 10921 colours, white and black among them); each value / 65535
    // to nine decimals, which the CDXML-to-CDX conversion takes back exactly
    for (let from = 0; from < 65536; from += 32757) {
      const want = Array.from({ length: Math.min(32757, 65536 - from) }, (_, k) => from + k);
      while (want.length % 3) want.push(0);
      const colors = Array.from({ length: want.length / 3 }, (_, k) => `<color r="${(want[3 * k] / 65535).toFixed(9)}" g="${(want[3 * k + 1] / 65535).toFixed(9)}" b="${(want[3 * k + 2] / 65535).toFixed(9)}"/>`).join('');
      const cdx = cdxmlToCdx(doc(colors, ''));
      expect(colorTable(cdx).slice(6)).toEqual(want);
      expect(colorTable(cdxmlToCdx(cdxToCdxml(cdx))).slice(6)).toEqual(want);
    }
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

  it('keeps the other words when the OvalType has spaces around it', () => {
    for (const type of [' Plain Dashed ', 'Plain Dashed ', '  Dashed']) {
      expect(first(round(doc('', oval(type))), 'graphic').getAttribute('OvalType')).toBe('Dashed');
    }
  });

  it('leaves out an empty or blank bit-field value instead of writing 0', () => {
    for (const v of ['', ' ']) {
      const bond = `<fragment id="2"><n id="3" p="100 100"/><n id="4" p="114 100"/><b id="5" B="3" E="4" Order="${v}"/></fragment>`;
      expect(first(round(doc('', bond)), 'b').getAttribute('Order')).toBeNull();
      const line = `<graphic id="2" GraphicType="Line" BoundingBox="10 10 50 10" LineType="${v}"/>`;
      expect(first(round(doc('', line)), 'graphic').getAttribute('LineType')).toBeNull();
    }
  });

  it('keeps the other words beside Plain in a LineType or ArrowType too (Plain Bold is Bold, Plain FullHead is FullHead)', () => {
    const line = `<graphic id="2" GraphicType="Line" BoundingBox="10 10 50 10" LineType="Plain Bold"/>`;
    expect(first(round(doc('', line)), 'graphic').getAttribute('LineType')).toBe('Bold');
    const arrow = `<graphic id="2" GraphicType="Line" BoundingBox="10 10 50 10" ArrowType="Plain FullHead"/>`;
    expect(first(round(doc('', arrow)), 'graphic').getAttribute('ArrowType')).toBe('FullHead');
  });

  it('reads Plain as no bit only in an OvalType: a bond Order of "Plain 2" is no order and is left out, not a double bond', () => {
    const bond = '<fragment id="2"><n id="3" p="100 100"/><n id="4" p="114 100"/><b id="5" B="3" E="4" Order="Plain 2"/></fragment>';
    expect(first(round(doc('', bond)), 'b').getAttribute('Order')).toBeNull();
  });
});
