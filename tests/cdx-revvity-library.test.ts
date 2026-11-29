// @vitest-environment jsdom
//
// CDX properties that tests/revvity-oracle.test.ts found wrong or lost when it first read our CDX
// with Revvity's own ChemDraw file library (2026-11-29). The numbers and kinds are from that
// library's source (github.com/Glysade/chemdraw v1.0.14, BSD 3-Clause; file named at each test),
// so these hold without the library built.

import { describe, it, expect } from 'vitest';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

const doc = (attrs: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8" ?><CDXML LabelFont="3" LabelSize="10" LabelFace="96" CaptionFont="3" CaptionSize="10"${attrs}>` +
  `<fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 540 720">${body}</page></CDXML>`;
const round = (xml: string) => new DOMParser().parseFromString(cdxToCdxml(cdxmlToCdx(xml)), 'application/xml').documentElement;
const first = (root: Element, name: string) => root.getElementsByTagName(name)[0];

/** The data of the first property `tag` in CDX bytes (searched for as tag, then length), after
 *  the first object `inside` (an object tag) where one is given. */
function prop(cdx: Uint8Array, tag: number, len?: number, inside?: number): number[] | null {
  let from = 28;
  if (inside !== undefined) while (from + 1 < cdx.length && !(cdx[from] === (inside & 0xff) && cdx[from + 1] === inside >> 8)) from++;
  for (let i = from; i + 4 <= cdx.length; i++) {
    if (cdx[i] !== (tag & 0xff) || cdx[i + 1] !== tag >> 8) continue;
    const n = cdx[i + 2] | (cdx[i + 3] << 8);
    if (len !== undefined && n !== len) continue;
    return [...cdx.subarray(i + 4, i + 4 + n)];
  }
  return null;
}

describe('CDX as ChemDraw\'s own code reads it', () => {
  it('keeps a closed curve closed (Closed, 0x0A39, no data: CDXCurve.cpp), and an open one open', () => {
    const xml = doc('', '<curve id="2" CurvePoints="0 0 10 0 20 10 20 20" Closed="yes" FillType="Solid"/>');
    expect(prop(cdxmlToCdx(xml), 0x0a39)).toEqual([]);
    expect(first(round(xml), 'curve').getAttribute('Closed')).toBe('yes');
    const open = xml.replace(' Closed="yes"', '');
    expect(prop(cdxmlToCdx(open), 0x0a39)).toBeNull();
    expect(first(round(open), 'curve').hasAttribute('Closed')).toBe(false);
  });

  it('writes FillType as bits, Shaded 4 (CDXConstants.h, CDXFillType)', () => {
    const xml = doc('', '<curve id="2" CurvePoints="0 0 10 0 20 10 20 20" Closed="yes" FillType="Shaded"/>');
    expect(prop(cdxmlToCdx(xml), 0x0a37, 2)).toEqual([4, 0]);
    expect(first(round(xml), 'curve').getAttribute('FillType')).toBe('Shaded');
  });

  it('knows every atom Geometry (CDXNode.cpp: Linear 2, Octahedral 11, "5" 10)', () => {
    for (const [name, n] of [['Linear', 2], ['Bent', 3], ['Octahedral', 11], ['5', 10]] as const) {
      const xml = doc('', `<fragment id="2"><n id="3" p="0 0" Geometry="${name}"/></fragment>`);
      expect(prop(cdxmlToCdx(xml), 0x0430, 1)).toEqual([n]);
      expect(first(round(xml), 'n').getAttribute('Geometry')).toBe(name);
    }
  });

  it('writes a template grid\'s PaneHeight as a plain number (CDXTemplateGrid.cpp)', () => {
    const xml = doc('', '<templategrid id="2" PaneHeight="200" NumRows="2" NumColumns="3" extent="100 100"/>');
    expect(prop(cdxmlToCdx(xml), 0x1000, 4)).toEqual([200, 0, 0, 0]);
    expect(first(round(xml), 'templategrid').getAttribute('PaneHeight')).toBe('200');
  });

  it('writes a chemical property\'s Name as plain text, with no style-run count (CDXChemicalProperty.cpp)', () => {
    const xml = doc('', '<chemicalproperty id="2" Name="Molecular Weight" ChemicalPropertyDisplayID="3"/>');
    expect(prop(cdxmlToCdx(xml), 0x0008, 16, 0x8020)).toEqual([...'Molecular Weight'].map((c) => c.charCodeAt(0)));
    expect(first(round(xml), 'chemicalproperty').getAttribute('Name')).toBe('Molecular Weight');
  });

  it('keeps annotations (object 0x802B; Keyword 0x1500 and Content 0x1501: CDXConstants.h, CDXAnnotation.cpp)', () => {
    const xml = doc('', '<annotation id="2" Keyword="note" Content="a note"/>');
    const cdx = cdxmlToCdx(xml);
    expect(prop(cdx, 0x1500)).toEqual([0, 0, ...[...'note'].map((c) => c.charCodeAt(0))]);
    const a = first(round(xml), 'annotation');
    expect([a.getAttribute('Keyword'), a.getAttribute('Content')]).toEqual(['note', 'a note']);
  });

  it('keeps the document\'s sequence settings (0x0828 to 0x082C and 0x0832, one byte each: CDXDocument.cpp)', () => {
    const attrs = ' AminoAcidTermini="NH2COOH" ShowSequenceTermini="yes" ShowSequenceBonds="no" ShowSequenceUnlinkedBranches="yes" ResidueWrapCount="40" ResidueBlockCount="10"';
    const cdx = cdxmlToCdx(doc(attrs, ''));
    expect([0x0828, 0x0829, 0x082a, 0x082b, 0x082c, 0x0832].map((t) => prop(cdx, t, 1))).toEqual([[2], [1], [0], [40], [10], [1]]);
    const back = round(doc(attrs, ''));
    for (const [k, v] of attrs.trim().split(' ').map((a) => a.split('='))) expect(back.getAttribute(k)).toBe(v.replace(/"/g, ''));
    // a count that does not fit ChemDraw's one signed byte is left out, not wrapped round
    expect(prop(cdxmlToCdx(doc(' ResidueWrapCount="300"', '')), 0x082b, 1)).toBeNull();
  });

  it('reads a sequence yes/no setting with no data as yes, as ChemDraw\'s code does (CDXDocument.cpp)', () => {
    const cdx = cdxmlToCdx(doc(' ResidueWrapCount="40"', ''));
    // the document's properties follow the 28-byte header: put an empty 0x0832 first
    const withEmpty = new Uint8Array([...cdx.subarray(0, 28), 0x32, 0x08, 0, 0, ...cdx.subarray(28)]);
    expect(new DOMParser().parseFromString(cdxToCdxml(withEmpty), 'application/xml').documentElement.getAttribute('ShowSequenceUnlinkedBranches')).toBe('yes');
  });

  it('gives an atom style with no face or size face 0 and size 0, which ChemDraw reads as not set (CDXGraphicObject.cpp)', () => {
    const xml = doc('', '<fragment id="2"><n id="3" p="0 0" LabelFont="3"/></fragment>');
    // font 3, face 0, size 0, colour 3 (the document's foreground, which ChemDraw leaves out of CDXML)
    expect(prop(cdxmlToCdx(xml), 0x080a, 8, 0x8004)).toEqual([3, 0, 0, 0, 0, 0, 3, 0]);
    const n = first(round(xml), 'n');
    expect([n.getAttribute('LabelFont'), n.hasAttribute('LabelFace'), n.hasAttribute('LabelSize')]).toEqual(['3', false, false]);
  });

  it('writes no OvalType for "Plain" or an oval with none of its bits, as ChemDraw reads "Plain" as Circle (CDXGraphic.cpp)', () => {
    const oval = (id: number, type: string) => `<graphic id="${id}" GraphicType="Oval" Center3D="50 50 0" MajorAxisEnd3D="60 50 0" MinorAxisEnd3D="50 55 0"${type}/>`;
    const plain = doc('', oval(2, ' OvalType="Plain"'));
    expect(prop(cdxmlToCdx(plain), 0x0a04)).toBeNull();
    expect(first(round(plain), 'graphic').hasAttribute('OvalType')).toBe(false);
    // and an OvalType of 0 in a CDX file reads as none
    const circle = cdxmlToCdx(doc('', oval(2, ' OvalType="Circle"')));
    const at = circle.findIndex((x, i) => x === 0x04 && circle[i + 1] === 0x0a && circle[i + 2] === 2 && circle[i + 3] === 0);
    expect(circle[at + 4]).toBe(1);
    circle[at + 4] = 0;
    const g = new DOMParser().parseFromString(cdxToCdxml(circle), 'application/xml').documentElement.getElementsByTagName('graphic')[0];
    expect(g.hasAttribute('OvalType')).toBe(false);
  });

  it('gives the document\'s label style a size of 0 when it has none, not 0xFFFF (CDXDocument.cpp)', () => {
    const xml = doc('', '').replace(' LabelSize="10"', '');
    // font 3, face 96, size 0, colour 3
    expect(prop(cdxmlToCdx(xml), 0x080a, 8)).toEqual([3, 0, 96, 0, 0, 0, 3, 0]);
    expect(round(xml).hasAttribute('LabelSize')).toBe(false);
  });

  it('reads a colour back so that ChemDraw\'s value x 255 rounded down gives the same 0-255 channel (CDXMLParser.cpp)', () => {
    const xml = doc('', '').replace('<fonttable>', '<colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/><color r="0.498039" g="0.25098" b="0.8"/></colortable><fonttable>');
    const c = round(xml).getElementsByTagName('color')[2];
    expect(['r', 'g', 'b'].map((k) => Math.floor(Number(c.getAttribute(k)) * 255))).toEqual([127, 64, 204]);
  });
});
