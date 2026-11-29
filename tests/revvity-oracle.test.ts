// @vitest-environment jsdom
//
// Chemweave's CDX and CDXML, checked with Revvity's own ChemDraw file-format library (BSD 3-Clause,
// github.com/Glysade/chemdraw v1.0.14: the CDX/CDXML object model from ChemDraw's code, which RDKit
// also reads ChemDraw files with) as an outside reader. scripts/revvity-oracle/build.mjs downloads
// and builds it into a small program, cdx-oracle; nothing of it is kept in the repository or goes
// into the app. Without that program this suite is skipped with a message (the Checks workflow's
// unit tests skip it); the ChemDraw library check workflow builds it and runs this file.
//
// Each section of the CDXML sampler (tests/cdxml-sampler.ts) is checked three ways: as built (a
// file shaped like ChemDraw's own, for the CDX converter), as Chemweave saves it again after opening
// it, and as Chemweave writes it fresh (a copy, or a new drawing). For each:
//   - the library opens it, and knows every element and attribute name in it (else ChemDraw's
//     reader skips that name: a misspelling, or something ChemDraw does not have);
//   - the library opens our CDX of it (src/io/cdx.ts cdxmlToCdx), and finds in it the same objects,
//     properties and values as in the CDXML (the library writes both out as CDXML, so both are
//     spelled its way);
//   - our CDX reader (cdxToCdxml) reads the library's own CDX of it back to the same.
// A difference found before this check was added is in FINDINGS, with the sections it shows in and
// what it is; the check fails on any other difference (or the same one in another section or with
// another value), and on a finding that no longer shows (take it off the list then). Never add a
// new difference to FINDINGS to make the check pass.
//
// What the library can't tell us: how ChemDraw draws a file (it is ChemDraw's file code, not
// ChemDraw); whether an attribute belongs on the element it is on (it knows names, not which
// element takes which); and plain CDX text past its first non-ASCII character (see sameAscii).
//
// REVVITY_ORACLE=<path> runs another build of cdx-oracle; REVVITY_ORACLE_REQUIRED=1 (set by the
// workflow) fails instead of skipping when it is missing.

import { describe, it, expect, beforeAll } from 'vitest';
import { samplerCdxml, sections } from './cdxml-sampler';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
// @ts-expect-error a plain JavaScript script
import { isCurrent } from '../scripts/revvity-oracle/build.mjs';
import { ORACLE, haveOracle, oracle, unknownNames, cdxmlDifferences, elementsByPath, type Difference } from './revvity-oracle';

const missing = !haveOracle();
// a program built from older files beside build.mjs would check the wrong thing
if (!missing && !process.env.REVVITY_ORACLE && !isCurrent()) {
  throw new Error(`${ORACLE} was built from older files in scripts/revvity-oracle/: run \`node scripts/revvity-oracle/build.mjs\` again`);
}
if (missing) {
  const msg = `ChemDraw library check skipped: ${ORACLE} is not built. Run \`node scripts/revvity-oracle/build.mjs\` (Linux or macOS; see its header) to check CDX and CDXML with it.`;
  if (process.env.REVVITY_ORACLE_REQUIRED) throw new Error(msg);
  console.log(msg);
}

// What the library itself can't read, so it is left out of what it is given, each with why.
const ORACLE_CANT_READ: { what: string; why: string; drop: (xml: string) => string }[] = [
  {
    what: 'regnum',
    why: 'the library knows the element name but has no reader for the object, and loses its place in the file after it (v1.0.14)',
    drop: (xml) => xml.replace(/<regnum\b[^>]*\/>/g, ''),
  },
];

/** Differences that come from the library, not from Chemweave. */
function libraryOnly(d: Difference): boolean {
  // UTF8Text (CDX 0x0709), which ChemDraw 25 writes beside a text's plain text, is newer than the
  // library: it keeps it as an unknown property, which shows as an added attribute. It is checked
  // on its own (utf8TextDifferences) instead.
  return d.key === 't@attrib0709' && d.a === undefined;
}

/** Plain CDX text, as far as the library can say. On Linux the library takes the bytes of a CDX
 *  text to be UTF-8 (Glysade left the conversion from the font's character set out), while
 *  ChemDraw writes them in the font's character set (Windows-1252 here): so from a text's first
 *  character outside ASCII on, a CDX text read or written by the library can't be compared. Up
 *  to there it must match exactly. Our UTF-8 text (utf8TextDifferences) is compared in full. */
const sameAscii = (want: string, got: string) => {
  const cut = [...want].findIndex((c) => c.charCodeAt(0) > 0x7f);
  return cut < 0 ? want === got : got.startsWith([...want].slice(0, cut).join(''));
};

const parseXml = (text: string) => new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');

/** Our CDX's UTF-8 text of each text object (CDX 0x0709, which the library hands back as
 *  attrib0709, a CDXString: run count, 10 bytes a run, then the text), against the text of the
 *  same object in the CDXML. */
function utf8TextDifferences(cdxml: string, fromCdx: string): Difference[] {
  const want = elementsByPath(cdxml);
  const out: Difference[] = [];
  for (const [path, t] of elementsByPath(fromCdx)) {
    if (t.nodeName !== 't') continue;
    const w = want.get(path);
    if (!w) continue; // (reported as missing or added by cdxmlDifferences)
    const text = [...w.getElementsByTagName('s')].map((r) => r.textContent ?? '').join('');
    const raw = t.getAttribute('attrib0709');
    if (text === '' && raw === null) continue;
    if (!raw?.startsWith('|x|')) { out.push({ key: 't@UTF8Text', line: `${path}: no UTF-8 text for "${text}"`, a: text }); continue; }
    const bytes = Uint8Array.from(raw.slice(3).match(/../g) ?? [], (h) => parseInt(h, 16));
    const runs = bytes.length >= 2 ? bytes[0] | (bytes[1] << 8) : 0;
    // (the library drops characters past U+FFFF, such as emoji, reading CDXML, so they don't count)
    const got = [...new TextDecoder().decode(bytes.subarray(2 + runs * 10))].filter((c) => c.codePointAt(0)! <= 0xffff).join('');
    if (got !== text) out.push({ key: 't@UTF8Text', line: `${path}: UTF-8 text "${got}", CDXML text "${text}"`, a: text, b: got });
  }
  return out;
}

// Differences found when this check was added (2026-11-29): by check and element@attribute, the
// sampler sections each shows in, and what is wrong. A difference passes only in the sections
// listed (and, where there is a test, only as described). Fix it in the writer or reader and take
// it off the list.
interface Finding { sections: number[]; why: string; test?: (d: Difference) => boolean }
const SEQ = 'our CDX drops the document\'s sequence settings (AminoAcidTermini, ShowSequenceTermini, ShowSequenceBonds, ShowSequenceUnlinkedBranches, ResidueWrapCount, ResidueBlockCount)';
const ALL = Array.from({ length: sections.length }, (_, i) => i);
const missingIn = (d: Difference) => d.b === undefined;
const addedIn = (d: Difference) => d.a === undefined;
const was = (a: string, b?: string) => (d: Difference) => d.a === a && d.b === b;
const FINDINGS: Record<string, Finding> = {
  'cdx-open:refused: std::bad_alloc': { sections: [22], why: 'our CDX writes a chemicalproperty Name as a styled string (two leading zero bytes for "no style runs"); ChemDraw\'s code (CDXChemicalProperty.cpp) reads it as a plain string, so the name starts with two NUL characters, on which the library then loops until it runs out of memory. The other checks of section 22 leave the names out' },
  ...Object.fromEntries(['AminoAcidTermini', 'ShowSequenceTermini', 'ShowSequenceBonds', 'ShowSequenceUnlinkedBranches', 'ResidueWrapCount', 'ResidueBlockCount'].flatMap((a) => [
    [`cdx:CDXML@${a}`, { sections: ALL, why: SEQ, test: missingIn }],
    [`read:CDXML@${a}`, { sections: ALL, why: `our CDX reader drops ${SEQ.slice(14)}`, test: missingIn }],
  ])),
  'cdx:annotation': { sections: [24], why: 'our CDX drops annotation objects', test: (d) => d.line.endsWith('is missing') },
  'read:annotation': { sections: [24], why: 'our CDX reader drops annotation objects', test: (d) => d.line.endsWith('is missing') },
  'cdx:arrow@FillType': { sections: [14], why: 'our CDX turns FillType "Shaded" into "Unspecified" (arrows and curves)', test: was('Shaded', 'Unspecified') },
  'cdx:curve@FillType': { sections: [15], why: 'see cdx:arrow@FillType', test: was('Shaded', 'Unspecified') },
  'read:arrow@FillType': { sections: [14], why: 'our CDX reader drops FillType "Shaded" (arrows and curves)', test: was('Shaded') },
  'read:curve@FillType': { sections: [15], why: 'see read:arrow@FillType', test: was('Shaded') },
  'cdx:curve@Closed': { sections: [15], why: 'our CDX drops Closed="yes" on curves, so a closed outline opens up', test: was('yes') },
  'read:curve@Closed': { sections: [15], why: 'our CDX reader drops Closed="yes" on curves', test: was('yes') },
  'cdx:graphic@ArrowType': { sections: [11], why: 'our CDX adds ArrowType NoHead to graphic lines that had none (the default, so likely harmless)', test: (d) => addedIn(d) && d.b === 'NoHead' },
  'cdx:n@Geometry': { sections: [8], why: 'our CDX drops or changes the Geometry of atoms (Linear, Bent, Tetrahedral, ...): its numbers do not match ChemDraw\'s list' },
  'read:n@Geometry': { sections: [8], why: 'our CDX reader drops or changes the Geometry of atoms (as cdx:n@Geometry)' },
  'cdx:n@LabelFace': { sections: [5], why: 'a fresh write\'s CDX gives an atom LabelFace 65535 where its CDXML has none', test: (d) => addedIn(d) && d.b === '65535' },
  'read:n@LabelSize': { sections: [5], why: 'our CDX reader drops LabelSize on an atom', test: missingIn },
  'read:graphic@OvalType': { sections: [12], why: 'our CDX reader turns an OvalType that the library spells as nothing (a combination such as "Circle Filled") into "Circle"', test: was('', 'Circle') },
  'cdx:templategrid@PaneHeight': { sections: ALL, why: 'our CDX writes PaneHeight as a coordinate (x 65536); ChemDraw\'s code (CDXTemplateGrid.cpp) reads it as a plain integer', test: was('200', '13107200') },
  'read:templategrid@PaneHeight': { sections: ALL, why: 'our CDX reader reads PaneHeight as a coordinate (as cdx:templategrid@PaneHeight)', test: was('200', '0') },
  'cdx:crossreference@CrossReferenceIdentifier': { sections: [22], why: 'our CDX writes the crossreference properties under the wrong CDX tags: Identifier comes back as another of them, and Container and Document appear', test: was('SEQ-1', 'ref-1') },
  'cdx:crossreference@CrossReferenceContainer': { sections: [22], why: 'see cdx:crossreference@CrossReferenceIdentifier', test: addedIn },
  'cdx:crossreference@CrossReferenceDocument': { sections: [22], why: 'see cdx:crossreference@CrossReferenceIdentifier', test: addedIn },
  'cdx:crossreference@CrossReferenceSequence': { sections: [22], why: 'see cdx:crossreference@CrossReferenceIdentifier', test: addedIn },
  // the library has no reader for these fragment properties and keeps them as raw bytes (|x|hex):
  // from CDXML the text of the value, from CDX the bytes, so the two can't match even when right
  ...Object.fromEntries(['Absolute', 'Racemic', 'Relative'].map((a) => [`cdx:fragment@${a}`, { sections: [23], why: 'the library keeps this flag as raw bytes: "yes" from CDXML, our 1-byte 01 from CDX (not comparable here)', test: was('|x|796573', '|x|01') }])),
  'cdx:fragment@Formula': { sections: [23], why: 'our CDX writes a fragment Formula as a styled string (two leading zero bytes), as with chemicalproperty Name; the library keeps it as raw bytes, so whether ChemDraw reads it plain is not shown here', test: (d) => !!d.a && d.b === d.a.replace('|x|', '|x|0000') },
  'cdx:fragment@Weight': { sections: [23], why: 'the library keeps Weight as raw bytes: the text "44.1" from CDXML, our 8-byte number from CDX (not comparable here)', test: was('|x|34342E31', '|x|CDCCCCCCCC0C4640') },
  'read:fragment@Weight': { sections: [23], why: 'the library writes Weight into CDX as the raw text it read ("44.1"), not as a number, so our reader (rightly) can\'t read it; not ours', test: (d) => d.a === '|x|34342E31' && d.b === undefined },
  'cdx:constraint@Name': { sections: [22], why: 'our CDX writes a constraint Name as a styled string (two leading zero bytes), as with chemicalproperty Name; the library keeps it as raw bytes, so whether ChemDraw reads it plain is not shown here', test: (d) => !!d.a && !!d.b && d.b === d.a.replace('|x|', '|x|0000') },
  'cdx:chemicalproperty@ChemicalPropertyType': { sections: [22], why: 'our CDX writes a ChemicalPropertyType that the CDXML does not show: the library ignores ChemicalPropertyType in CDXML but reads it in CDX, so which side is right is not shown here', test: addedIn },
  'cdx:objecttag@PositioningAngle': { sections: [22], why: 'see read:objecttag@PositioningAngle; our CDX drops the overflowed value', test: missingIn },
  'read:objecttag@PositioningAngle': { sections: [22], why: 'the sampler writes PositioningAngle as 45 x 65536, but ChemDraw\'s code reads CDXML PositioningAngle in degrees (CDXObjectTag.cpp, DegreesToCdxAngle), so the value overflows; the sampler should write 45', test: was('-32768', '352') },
  'cdx:objecttag@Value': { sections: [22], why: 'our CDX writes an empty Value (two zero bytes) for the sampler\'s TagType Unknown tag, which the CDXML has as Value=""', test: (d) => addedIn(d) && d.b === '|x|0000' },
  'cdx:t@UTF8Text': { sections: [10], why: 'line breaks are \\r in our UTF-8 text (CDX 0x0709) where the text has \\n; ChemDraw\'s plain CDX text uses \\r, and whether its UTF-8 text does too is not shown here (a laptop check with ChemDraw 25)', test: (d) => !!d.a && !!d.b && d.a.replace(/\n/g, '\r') === d.b },
  'names:CDXML@NumberResidueBlocks': { sections: ALL, why: 'the sampler\'s document has NumberResidueBlocks, which the library does not know (kept by Save from the file as opened)' },
  'names:CDXML@ResidueZigZag': { sections: ALL, why: 'the sampler\'s document has ResidueZigZag, which the library does not know (kept by Save from the file as opened)' },
  ...Object.fromEntries(['r', 'g', 'b'].map((c) => [`read:color@${c}`, {
    sections: ALL,
    why: 'ChemDraw\'s code reads a CDXML color channel as value x 255 rounded down (CDXMLParser.cpp), so the 4 decimals our CDX reader writes (0.4980 for 127/255) come back one step darker (126); 5 or more decimals would keep it',
    test: (d: Difference) => !!d.a && !!d.b && Number(d.a) - Number(d.b) > 0 && Number(d.a) - Number(d.b) < 1 / 255 + 1e-4,
  }])),
};

/** The file without the Name of each chemicalproperty (see the cdx-open finding). */
const withoutPropertyNames = (xml: string) => xml.replace(/(<chemicalproperty\b[^>]*?)\sName="[^"]*"/g, '$1');

type Way = 'as built' | 'saved' | 'fresh';
interface Seen { key: string; section: number; where: string; d?: Difference }

/** All differences, by check, for every sampler section written each way. */
function collect(): { opens: Seen[]; names: Seen[]; cdx: Seen[]; read: Seen[] } {
  const out = { opens: [] as Seen[], names: [] as Seen[], cdx: [] as Seen[], read: [] as Seen[] };
  sections.forEach(([title], i) => {
    let built = samplerCdxml((_, j) => j === i);
    for (const x of ORACLE_CANT_READ) built = x.drop(built);
    const ways: [Way, () => string][] = [
      ['as built', () => built],
      ['saved', () => writeCdxml(readCdxml(built).doc)],
      ['fresh', () => { const d = readCdxml(built).doc; d.source = null; return writeCdxml(d); }],
    ];
    for (const [way, make] of ways) {
      const where = `section ${i} (${title}), ${way}`;
      const xml = make();
      const rx = oracle(xml, 'cdxml', 'cdxml');
      if (!rx.ok) { out.opens.push({ key: `cdxml-open:${rx.error}`, section: i, where }); continue; }
      for (const n of unknownNames(xml)) out.names.push({ key: `names:${n}`, section: i, where });
      const whole = oracle(cdxmlToCdx(xml), 'cdx', 'cdxml');
      if (!whole.ok) out.opens.push({ key: `cdx-open:${whole.error}`, section: i, where });
      // compared without chemicalproperty names, so the finding on them (above) leaves the rest checked
      const plain = withoutPropertyNames(xml);
      const rp = plain === xml ? rx : oracle(plain, 'cdxml', 'cdxml');
      const rc = plain === xml ? whole : oracle(cdxmlToCdx(plain), 'cdx', 'cdxml');
      if (!rc.ok || !rp.ok) { if (plain !== xml) out.opens.push({ key: `cdx-open:${rc.error || rp.error}`, section: i, where: `${where}, chemicalproperty names left out` }); }
      else {
        for (const d of [...cdxmlDifferences(rp.text, rc.text, sameAscii), ...utf8TextDifferences(rp.text, rc.text)]) {
          if (!libraryOnly(d)) out.cdx.push({ key: `cdx:${d.key}`, section: i, where: `${where}: ${d.line}`, d });
        }
      }
      const lib = oracle(xml, 'cdxml', 'cdx');
      if (!lib.ok) { out.opens.push({ key: `cdxml-to-cdx:${lib.error}`, section: i, where }); continue; }
      const ry = oracle(cdxToCdxml(lib.bytes), 'cdxml', 'cdxml');
      if (!ry.ok) out.opens.push({ key: `read-open:${ry.error}`, section: i, where });
      else for (const d of cdxmlDifferences(rx.text, ry.text, sameAscii)) if (!libraryOnly(d)) out.read.push({ key: `read:${d.key}`, section: i, where: `${where}: ${d.line}`, d });
    }
  });
  return out;
}

/** What in `seen` no finding covers, with examples; and each finding of `prefix` (with the
 *  section) that no longer shows. */
function judge(seen: Seen[], prefix: string, findings: Record<string, Finding> = FINDINGS): { fresh: string[]; gone: string[] } {
  const covered = (s: Seen) => {
    const f = findings[s.key];
    return !!f && f.sections.includes(s.section) && (!f.test || !s.d || f.test(s.d));
  };
  const byKey = new Map<string, string[]>();
  for (const s of seen) if (!covered(s)) byKey.set(`${s.key} in section ${s.section}`, [...(byKey.get(`${s.key} in section ${s.section}`) ?? []), s.where]);
  const fresh = [...byKey].map(([k, w]) => `${k} (${w.length}x), e.g. ${w.slice(0, 2).join(' | ')}`);
  const gone: string[] = [];
  for (const [k, f] of Object.entries(findings)) {
    if (!k.startsWith(prefix)) continue;
    for (const sec of f.sections) if (!seen.some((s) => s.key === k && s.section === sec && covered(s))) gone.push(`${k} in section ${sec}`);
  }
  return { fresh, gone };
}

describe.skipIf(missing)('CDX and CDXML read by ChemDraw\'s own library (Revvity, BSD 3-Clause)', () => {
  it('catches a planted difference and a planted unknown name', () => {
    const xml = samplerCdxml((_, j) => j === 0);
    const a = oracle(xml, 'cdxml', 'cdxml');
    const b = oracle(xml.replace('Order="2"', 'Order="3"'), 'cdxml', 'cdxml');
    expect(a.ok && b.ok, a.error || b.error).toBe(true);
    expect(cdxmlDifferences(a.text, b.text).map((d) => d.key)).toContain('b@Order');
    expect(cdxmlDifferences(a.text, a.text)).toEqual([]);
    expect(unknownNames(xml.replace('Order="2"', 'Ordr="2"'))).toContain('b@Ordr');
    expect(unknownNames(xml.replace(/<fragment\b/, '<fragmnt').replace('</fragment>', '</fragmnt>'))).toContain('fragmnt');
    expect(oracle(new Uint8Array([1, 2, 3, 4]), 'cdx', 'cdxml').ok).toBe(false);
  });

  it('keeps text past ASCII, and catches a change in it', () => {
    const xml = samplerCdxml((_, j) => j === 0).replace(/(<s [^>]*>)([^<]*)/, '$1Kekul\u00e9 \u2212 \u03a9 end');
    const a = oracle(xml, 'cdxml', 'cdxml');
    expect(a.text).toContain('Kekul\u00e9 \u2212 \u03a9 end');
    const b = oracle(xml.replace('\u03a9 end', '\u03a9 eNd'), 'cdxml', 'cdxml');
    expect(cdxmlDifferences(a.text, b.text).map((d) => d.key)).toContain('s#text');
    // our CDX's UTF-8 text is compared in full
    const c = oracle(cdxmlToCdx(xml), 'cdx', 'cdxml');
    expect(utf8TextDifferences(a.text, c.text)).toEqual([]);
    expect(utf8TextDifferences(b.text, c.text).map((d) => d.key)).toContain('t@UTF8Text');
  });

  it('fails on a difference not in the findings, in another section or with another value, and on a finding gone', () => {
    const d: Difference = { key: 'curve@Closed', line: 'x', a: 'yes' };
    const list: Record<string, Finding> = { 'cdx:curve@Closed': { sections: [15], why: 'test', test: (x) => x.a === 'yes' && x.b === undefined } };
    const at = (section: number, diff: Difference): Seen => ({ key: `cdx:${diff.key}`, section, where: `section ${section}`, d: diff });
    expect(judge([at(15, d)], 'cdx:', list)).toEqual({ fresh: [], gone: [] });
    expect(judge([at(15, d), at(3, d)], 'cdx:', list).fresh).toHaveLength(1);
    expect(judge([at(15, { ...d, b: 'no' })], 'cdx:', list).fresh).toHaveLength(1);
    expect(judge([at(15, { ...d, key: 'curve@Other' })], 'cdx:', list).fresh).toHaveLength(1);
    expect(judge([], 'cdx:', list).gone).toEqual(['cdx:curve@Closed in section 15']);
  });

  let seen: ReturnType<typeof collect>;
  // (about 15 s: some 450 runs of the library)
  beforeAll(() => { seen = collect(); }, 180_000);

  it('opens every file and our CDX of it', () => {
    const { fresh, gone } = judge(seen.opens, 'cdx-open:');
    expect(fresh, 'files the library could not open').toEqual([]);
    expect(gone, 'findings no longer seen: take them off FINDINGS').toEqual([]);
  });

  it('knows every element and attribute name we write', () => {
    const { fresh, gone } = judge(seen.names, 'names:');
    expect(fresh, 'names ChemDraw\'s reader does not know, so it skips them').toEqual([]);
    expect(gone, 'findings no longer seen: take them off FINDINGS').toEqual([]);
  });

  it('finds in our CDX what is in our CDXML', () => {
    const { fresh, gone } = judge(seen.cdx, 'cdx:');
    expect(fresh, 'differences between our CDX and our CDXML of the same drawing').toEqual([]);
    expect(gone, 'findings no longer seen: take them off FINDINGS').toEqual([]);
  });

  it('our CDX reader reads the library\'s CDX back to the same', () => {
    const { fresh, gone } = judge(seen.read, 'read:');
    expect(fresh, 'what our CDX reader changes in a CDX file written by ChemDraw\'s code').toEqual([]);
    expect(gone, 'findings no longer seen: take them off FINDINGS').toEqual([]);
  });
});
