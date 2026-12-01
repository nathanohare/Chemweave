// @vitest-environment jsdom
//
// The byte length of every fixed-width CDX property this program writes, against ChemDraw's own.
// A wrong length makes ChemDraw 25 refuse the whole file ("The specified file type is not
// understood or not supported"): a one-byte yes/no where ChemDraw writes none (TLC plates' Show
// settings), one rounded byte for a FLOAT64 (RelationValue). The lengths below are as ChemDraw 25
// wrote them when it saved the CDXML sampler (scripts/samplers/cdxml-sampler.ts) as CDX on the laptop, by
// object and property number; that file is not in the repository.
//
// Every object and property pair our CDX of the sampler holds must be listed, in CHEMDRAW or in
// NOT_MEASURED below, so a property added to the writer can't go unchecked (2026-11-30: before,
// a pair missing from the table passed without a look).

import { describe, it, expect } from 'vitest';
import { samplerCdxml } from '../scripts/samplers/cdxml-sampler';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

const OBJECT_NAMES: Record<number, string> = {
  0x8001: 'page', 0x8002: 'group', 0x8003: 'fragment', 0x8004: 'n', 0x8005: 'b', 0x8006: 't', 0x8007: 'graphic',
  0x8008: 'curve', 0x8009: 'embeddedobject', 0x800a: 'altgroup', 0x800d: 'scheme', 0x800e: 'step', 0x8010: 'spectrum',
  0x8011: 'objecttag', 0x8016: 'table', 0x8017: 'bracketedgroup', 0x8018: 'bracketattachment', 0x8019: 'crossingbond',
  0x801a: 'border', 0x801b: 'geometry', 0x801c: 'constraint', 0x801d: 'tlcplate', 0x801e: 'tlclane', 0x801f: 'tlcspot',
  0x8020: 'chemicalproperty', 0x8021: 'arrow', 0x8032: 'ColoredMolecularArea',
};

/** ChemDraw 25's length for each property, as "object tag" (the document's own as "doc"). */
const CHEMDRAW: Record<string, number> = {
  'ColoredMolecularArea 0302': 2, 'altgroup 0204': 16, 'altgroup 0b00': 16, 'altgroup 0b01': 16, 'altgroup 0b02': 2, 'arrow 0204': 16, 'arrow 0207': 12, 'arrow 0208': 12,
  'arrow 020d': 12, 'arrow 020e': 12, 'arrow 020f': 12, 'arrow 0301': 2, 'arrow 0806': 4, 'arrow 0807': 4, 'arrow 0a01': 2, 'arrow 0a20': 2,
  'arrow 0a21': 2, 'arrow 0a2f': 2, 'arrow 0a30': 2, 'arrow 0a31': 2, 'arrow 0a33': 2, 'arrow 0a35': 2, 'arrow 0a36': 2, 'arrow 0a37': 2,
  'arrow 0a3a': 0, 'arrow 0a3b': 1, 'b 000a': 2, 'b 0301': 2, 'b 0600': 2, 'b 0601': 2, 'b 0602': 2, 'b 0603': 2,
  'b 0604': 4, 'b 0605': 4, 'b 0606': 1, 'b 0607': 1, 'b 060a': 1, 'b 0804': 2, 'b 0806': 4, 'b 0807': 4,
  'b 0808': 4, 'b 0809': 4, 'border 0301': 1, 'border 0807': 4, 'border 0825': 2, 'border 0a01': 1, 'bracketattachment 0a2b': 4, 'bracketedgroup 0a24': 2,
  'chemicalproperty 0bb0': 4, 'chemicalproperty 0bb1': 4, 'chemicalproperty 0bb2': 0, 'chemicalproperty 0d06': 1, 'chemicalproperty 0d08': 8, 'constraint 0b83': 1, 'constraint 0b84': 8, 'constraint 0b85': 8,
  'curve 0301': 2, 'curve 0a08': 2, 'curve 0a20': 2, 'curve 0a2f': 2, 'curve 0a30': 2, 'curve 0a31': 2, 'curve 0a35': 2, 'curve 0a36': 2,
  'curve 0a37': 2, 'doc 0204': 16, 'doc 0301': 2, 'doc 0302': 2, 'doc 043a': 1, 'doc 043b': 1, 'doc 043c': 1, 'doc 0442': 1,
  'doc 0443': 1, 'doc 0444': 1, 'doc 0445': 1, 'doc 060c': 1, 'doc 060d': 1, 'doc 060f': 1, 'doc 0708': 1, 'doc 0802': 16,
  'doc 0803': 4, 'doc 0804': 2, 'doc 0805': 4, 'doc 0806': 4, 'doc 0807': 4, 'doc 0808': 4, 'doc 0809': 4, 'doc 080c': 1,
  'doc 080d': 1, 'doc 0823': 1, 'doc 0901': 8, 'doc 0902': 8, 'embeddedobject 000a': 2, 'embeddedobject 0204': 16, 'embeddedobject 0205': 4, 'geometry 0b80': 1,
  'geometry 0b81': 8, 'graphic 000a': 2, 'graphic 0204': 16, 'graphic 020d': 12, 'graphic 020e': 12, 'graphic 020f': 12, 'graphic 0301': 2, 'graphic 0807': 4,
  'graphic 0a00': 2, 'graphic 0a01': 2, 'graphic 0a02': 2, 'graphic 0a03': 2, 'graphic 0a04': 2, 'graphic 0a06': 2, 'graphic 0a07': 2, 'graphic 0a20': 2,
  'graphic 0a21': 2, 'graphic 0a22': 2, 'graphic 0a24': 1, 'graphic 0a32': 2, 'graphic 0a3c': 2, 'group 1100': 1, 'n 000a': 2, 'n 000f': 0,
  'n 0011': 1, 'n 0200': 8, 'n 0201': 12, 'n 0301': 2, 'n 0400': 2, 'n 0401': 1, 'n 0402': 2, 'n 0420': 2,
  'n 0421': 1, 'n 0422': 1, 'n 0423': 1, 'n 0425': 1, 'n 0426': 1, 'n 0427': 0, 'n 0428': 1, 'n 0429': 0,
  'n 042b': 2, 'n 042e': 0, 'n 042f': 0, 'n 0430': 1, 'n 0435': 1, 'n 0436': 1, 'n 0437': 1, 'n 0438': 1,
  'n 043c': 1, 'n 043f': 1, 'n 0440': 1, 'n 0446': 1, 'n 0447': 2, 'objecttag 0d00': 2, 'objecttag 0d03': 1, 'objecttag 0d06': 1,
  'objecttag 0d07': 4, 'objecttag 0d08': 8, 'page 0204': 16, 'page 080f': 2, 'page 0810': 2, 'page 0811': 1, 'page 0812': 4, 'page 0813': 4,
  'page 0816': 4, 'page 0818': 4, 'page 0819': 0, 'spectrum 0204': 16, 'spectrum 0a80': 8, 'spectrum 0a81': 8, 'spectrum 0a82': 2, 'spectrum 0a83': 2,
  'spectrum 0a87': 2, 't 0200': 8, 't 0205': 4, 't 0701': 1, 't 0702': 2, 't 0703': 2, 't 0705': 1, 't 0708': 1,
  't 080c': 1, 't 0823': 1, 'table 0204': 16, 'tlcplate 0204': 16, 'tlcplate 0209': 8, 'tlcplate 020a': 8, 'tlcplate 020b': 8, 'tlcplate 020c': 8,
  'tlcplate 0aa0': 8, 'tlcplate 0aa1': 8, 'tlcplate 0aa2': 0, 'tlcplate 0aa3': 0, 'tlcplate 0aa4': 0, 'tlcspot 0812': 4, 'tlcspot 0813': 4, 'tlcspot 0a08': 2,
  'tlcspot 0ab0': 8, 'tlcspot 0ab1': 4, 'tlcspot 0ab2': 0,
};

/**
 * The pairs ChemDraw 25's own length was not recorded for: a number is the length ChemDraw's file
 * library writes (github.com/Glysade/chemdraw v1.0.14, the writer of that object, named beside
 * it; where the library writes nothing, the type CDXConstants.h gives), and the test holds ours to
 * it. 'varies': a text, list or picture, whose length depends on what it holds. A new pair goes
 * into CHEMDRAW once ChemDraw 25 has written it (a laptop check), or here with its source.
 */
const NOT_MEASURED: Record<string, number | 'varies'> = {
  // CDXDocument.cpp: UINT8 / INT8; CDXFontStyle is 8 bytes (CDXDocument.cpp, CDXIO.cpp)
  'doc 0828': 1, 'doc 0829': 1, 'doc 082a': 1, 'doc 0832': 1, 'doc 082b': 1, 'doc 082c': 1, 'doc 080a': 8, 'doc 080b': 8,
  // texts, the color and font tables
  'doc 0003': 'varies', 'doc 0008': 'varies', 'doc 0300': 'varies', 'doc 0100': 'varies',
  // CDXPage.cpp: Header and Footer are texts, PageDefinition UINT8, BackgroundColor UINT16
  'page 0815': 'varies', 'page 0817': 'varies', 'page 1ff1': 1, 'page 0302': 2,
  // CDXText.cpp: the text, its UTF-8 text and its LineStarts list
  't 0700': 'varies', 't 0709': 'varies', 't 0704': 'varies',
  // BackgroundColor, UINT16 on every graphic object (CDXGraphicObject.cpp)
  'b 0302': 2, 'graphic 0302': 2, 'curve 0302': 2,
  // CDXGraphic.cpp: Orbital_Type INT16; CDXGraphicObject.cpp: RepresentsProperty, an object id and a property number
  'graphic 0a05': 2, 'graphic 000e': 6,
  // CDXNode.cpp: AltGroupID an object id, LinkCountLow and High UINT16; the rest texts or lists
  'n 0434': 4, 'n 043d': 2, 'n 043e': 2, 'n 0439': 'varies', 'n 0010': 'varies', 'n 0403': 'varies', 'n 0433': 'varies', 'n 0432': 'varies',
  // CDXCurve.cpp: Closed is written with no data; the points are a list
  'curve 0a39': 0, 'curve 0a23': 'varies',
  // CDXBracketedGroup.cpp: RepeatPattern and FlipType INT16, RepeatCount FLOAT64; the rest a text or a list
  'bracketedgroup 0a25': 2, 'bracketedgroup 0a26': 2, 'bracketedgroup 0a28': 8, 'bracketedgroup 0a2a': 'varies', 'bracketedgroup 0a27': 'varies',
  // CDXBracketedGroup.cpp (its crossing bond): BondID and InnerAtomID, object ids
  'crossingbond 0a2c': 4, 'crossingbond 0a2d': 4,
  // CDXReactionStep.cpp: lists of object ids
  'step 0c00': 'varies', 'step 0c01': 'varies', 'step 0c02': 'varies', 'step 0c03': 'varies', 'step 0c04': 'varies', 'step 0c05': 'varies', 'step 0c06': 'varies', 'step 0c07': 'varies',
  // CDXSpectrum.cpp: YLow and YScale FLOAT64; the axis labels texts, the data a list of numbers
  'spectrum 0a88': 8, 'spectrum 0a89': 8, 'spectrum 0a84': 'varies', 'spectrum 0a85': 'varies', 'spectrum 0a86': 'varies',
  // pictures
  'embeddedobject 0a70': 'varies', 'embeddedobject 0a72': 'varies',
  // CDXObjectTag.cpp: Persistent UINT8; CDXGraphicObject.cpp: Visible INT8; the name and value vary
  'objecttag 0d04': 1, 'objecttag 0011': 1, 'objecttag 0008': 'varies', 'objecttag 0d05': 'varies',
  // registry number (0x800c): texts
  '800c 000b': 'varies', '800c 000c': 'varies',
  // CDXGeometry.cpp, CDXConstraint.cpp: PointIsDirected and IgnoreUnconnectedAtoms with no data; names and lists vary
  'geometry 0b88': 0, 'constraint 0b86': 0, 'geometry 0b82': 'varies', 'constraint 0008': 'varies', 'constraint 0b82': 'varies',
  'chemicalproperty 0008': 'varies', 'chemicalproperty 0b82': 'varies', 'ColoredMolecularArea 0b82': 'varies',
  // sequence (0x8013), cross-reference (0x8014) and annotation (0x802b): texts
  '8013 0e00': 'varies', '8014 0f00': 'varies', '8014 0f01': 'varies', '8014 0f02': 'varies', '8014 0f03': 'varies', '802b 1500': 'varies', '802b 1501': 'varies',
  // fragment: the library writes none of these; CDXConstants.h: Racemic, Absolute and Relative
  // CDXBoolean (1 byte), Weight FLOAT64; the formula and connection order vary
  'fragment 0500': 1, 'fragment 0501': 1, 'fragment 0502': 1, 'fragment 0504': 8, 'fragment 0503': 'varies', 'fragment 0505': 'varies',
  // CDXSplitter.cpp (0x8015): Position a CDXPoint2D, PageDefinition UINT8
  '8015 0200': 8, '8015 1ff1': 1,
  // CDXTemplateGrid.cpp (0x800b): Extent a CDXPoint2D, PaneHeight a CDXCoordinate, NumRows and NumColumns INT16
  '800b 0202': 8, '800b 1000': 4, '800b 1001': 2, '800b 1002': 2,
};

/** The lengths a CDX file gives each property, by object and property number. */
function lengths(buf: Uint8Array): Map<string, Set<number>> {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = new Map<string, Set<number>>();
  const stack = ['doc'];
  let i = 28;
  while (i + 2 <= buf.length) {
    const tag = d.getUint16(i, true); i += 2;
    if (tag === 0) { stack.pop(); if (!stack.length) break; continue; }
    if (tag & 0x8000) { i += 4; stack.push(OBJECT_NAMES[tag] ?? tag.toString(16)); continue; }
    let len = d.getUint16(i, true); i += 2;
    if (len === 0xffff) { len = d.getUint32(i, true); i += 4; }
    const k = `${stack[stack.length - 1]} ${tag.toString(16).padStart(4, '0')}`;
    out.set(k, (out.get(k) ?? new Set()).add(len));
    i += len;
  }
  return out;
}

/** The CDX file with each property named in `keys` cut to its first byte. */
function cutToOneByte(buf: Uint8Array, keys: string[]): Uint8Array {
  const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: number[] = [...buf.subarray(0, 28)];
  const stack = ['doc'];
  let i = 28;
  while (i + 2 <= buf.length) {
    const start = i;
    const tag = d.getUint16(i, true); i += 2;
    if (tag === 0) { out.push(0, 0); stack.pop(); if (!stack.length) break; continue; }
    if (tag & 0x8000) { i += 4; out.push(...buf.subarray(start, i)); stack.push(OBJECT_NAMES[tag] ?? tag.toString(16)); continue; }
    let len = d.getUint16(i, true); i += 2;
    if (len === 0xffff) { len = d.getUint32(i, true); i += 4; }
    const k = `${stack[stack.length - 1]} ${tag.toString(16).padStart(4, '0')}`;
    if (keys.includes(k)) out.push(tag & 0xff, tag >> 8, 1, 0, buf[i]);
    else out.push(...buf.subarray(start, i + len));
    i += len;
  }
  out.push(...buf.subarray(i));
  return new Uint8Array(out);
}

describe('CDX property lengths', () => {
  it('match ChemDraw 25\'s for every fixed-width property in the sampler', () => {
    const ours = lengths(cdxmlToCdx(samplerCdxml()));
    const wrong = Object.entries(CHEMDRAW).filter(([k, n]) => ours.has(k) && [...ours.get(k)!].some((x) => x !== n))
      .map(([k, n]) => `${k}: ${[...ours.get(k)!].join(',')} (ChemDraw ${n})`);
    expect(wrong).toEqual([]);
    const wrongToo = Object.entries(NOT_MEASURED).filter(([k, n]) => n !== 'varies' && ours.has(k) && [...ours.get(k)!].some((x) => x !== n))
      .map(([k, n]) => `${k}: ${[...ours.get(k)!].join(',')} (ChemDraw's library ${n})`);
    expect(wrongToo).toEqual([]);
    // (and the sampler still holds the ones that went wrong before)
    for (const k of ['bracketedgroup 0a25', 'bracketedgroup 0a26', 'tlcplate 0aa2', 'tlcspot 0ab2', 'geometry 0b81', 'border 0a01', 'bracketedgroup 0a24', 'graphic 0a24', 'chemicalproperty 0bb2']) expect(ours.has(k)).toBe(true);
  });

  it('lists every object and property pair our CDX of the sampler holds', () => {
    const ours = lengths(cdxmlToCdx(samplerCdxml()));
    const unlisted = [...ours.keys()].filter((k) => !(k in CHEMDRAW) && !(k in NOT_MEASURED)).sort();
    expect(unlisted, 'add each to CHEMDRAW (ChemDraw 25\'s length) or NOT_MEASURED (with its source)').toEqual([]);
    // and NOT_MEASURED names only pairs the sampler still holds and ChemDraw 25 hasn't measured, so it
    // doesn't outlive what it checks. (Covered: what the sampler holds; a property the writer can give
    // that the sampler never has is not, so a new property goes into the sampler as well.)
    const gone = Object.keys(NOT_MEASURED).filter((k) => !ours.has(k) || k in CHEMDRAW);
    expect(gone).toEqual([]);
  });

  it('still reads a bracketed group\'s repeat pattern and flip type of one byte, as Chemweave wrote them before', () => {
    const cdx = cdxmlToCdx(samplerCdxml());
    const cut = cutToOneByte(cdx, ['bracketedgroup 0a25', 'bracketedgroup 0a26']);
    // (the cut file has them in one byte, whatever the writer gives them)
    for (const k of ['bracketedgroup 0a25', 'bracketedgroup 0a26']) expect([...lengths(cut).get(k)!]).toEqual([1]);
    const attrs = (xml: string) => [...xml.matchAll(/<bracketedgroup\b[^>]*>/g)].map((m) => [/PolymerRepeatPattern="[^"]*"/.exec(m[0])?.[0], /PolymerFlipType="[^"]*"/.exec(m[0])?.[0]]);
    // the sampler's polymer brackets, as scripts/samplers/cdxml-sampler.ts writes them (the multiple group has neither)
    const want = [['HeadToTail', 'NoFlip'], [undefined, undefined], ['HeadToHead', 'Unspecified'], ['EitherUnknown', 'Flip']]
      .map(([r, f]) => [r && `PolymerRepeatPattern="${r}"`, f && `PolymerFlipType="${f}"`]);
    expect(attrs(cdxToCdxml(cdx))).toEqual(want);
    expect(attrs(cdxToCdxml(cut))).toEqual(want);
  });
});
