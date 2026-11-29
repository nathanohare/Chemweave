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
// A difference found before this check was added is in FINDINGS with what it is; the check fails
// on any other difference, and on a finding that no longer shows (take it off the list then).
// Never add a new difference to FINDINGS to make the check pass.
//
// REVVITY_ORACLE=<path> runs another build of cdx-oracle; REVVITY_ORACLE_REQUIRED=1 (set by the
// workflow) fails instead of skipping when it is missing.

import { describe, it, expect, beforeAll } from 'vitest';
import { samplerCdxml, sections } from './cdxml-sampler';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { ORACLE, haveOracle, oracle, unknownNames, cdxmlDifferences, type Difference } from './revvity-oracle';

const missing = !haveOracle();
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

/** Differences that come from the library, not from Chemweave, each with why. */
function libraryOnly(d: Difference): boolean {
  // UTF8Text (CDX 0x0709), which ChemDraw 25 writes beside a text's plain text, is newer than the
  // library: it keeps it as an unknown property, which shows as an added attribute
  if (d.key === 't@attrib0709') return true;
  // a property the library reads only as raw bytes (|x|hex): it can't say what the value is
  if (d.a?.startsWith('|x|') || d.b?.startsWith('|x|')) return true;
  return false;
}

/** Text as far as the library keeps it. Reading CDXML, it turns text into the font's own character
 *  set (Latin-1 here) and loses the rest of a text from the first character outside it ("Charge
 *  \u22121" comes out as "Charge "); plain CDX text has "?" there. So text counts only up to there. */
const latin1 = (s: string) => {
  const cut = [...s].findIndex((c) => c === '?' || c.charCodeAt(0) > 0xff);
  return (cut < 0 ? s : [...s].slice(0, cut).join('')).trimEnd();
};

// Differences found when this check was added (2026-11-29), by check and element@attribute. Each
// says what is wrong; fix it in the writer or reader and take it off the list.
const FINDINGS: Record<string, string> = {
  'cdx-open:timeout': 'section 22: our CDX writes a chemicalproperty Name as a styled string (two leading zero bytes for "no style runs"); ChemDraw\'s code reads that property as a plain string, so the name starts with two NUL characters (the library then loops forever turning it to text)',
  'cdx:CDXML@AminoAcidTermini': 'our CDX drops the document\'s sequence settings (AminoAcidTermini, ShowSequenceTermini, ShowSequenceBonds, ShowSequenceUnlinkedBranches, ResidueWrapCount, ResidueBlockCount)',
  'cdx:CDXML@ShowSequenceTermini': 'see AminoAcidTermini',
  'cdx:CDXML@ShowSequenceBonds': 'see AminoAcidTermini',
  'cdx:CDXML@ShowSequenceUnlinkedBranches': 'see AminoAcidTermini',
  'cdx:CDXML@ResidueWrapCount': 'see AminoAcidTermini',
  'cdx:CDXML@ResidueBlockCount': 'see AminoAcidTermini',
  'cdx:annotation': 'our CDX drops annotation objects',
  'cdx:arrow@FillType': 'FillType "Shaded" becomes "Unspecified" in our CDX (arrows and curves)',
  'cdx:curve@FillType': 'see arrow@FillType',
  'cdx:curve@Closed': 'our CDX drops Closed="yes" on curves, so a closed outline opens up',
  'cdx:graphic@ArrowType': 'our CDX adds ArrowType NoHead to graphic lines that had none (the default, so likely harmless)',
  'cdx:n@Geometry': 'our CDX drops the Geometry of atoms (Linear, Bent, Tetrahedral...)',
  'cdx:n@LabelFace': 'a fresh write\'s CDX gives an atom LabelFace 65535 where its CDXML has none',
  'cdx:templategrid@PaneHeight': 'our CDX writes PaneHeight as a coordinate (x 65536); ChemDraw\'s code reads it as a plain integer',
  'read:CDXML@AminoAcidTermini': 'our CDX reader drops the document\'s sequence settings (as cdx:CDXML@AminoAcidTermini)',
  'read:CDXML@ShowSequenceTermini': 'see read:CDXML@AminoAcidTermini',
  'read:CDXML@ShowSequenceBonds': 'see read:CDXML@AminoAcidTermini',
  'read:CDXML@ShowSequenceUnlinkedBranches': 'see read:CDXML@AminoAcidTermini',
  'read:CDXML@ResidueWrapCount': 'see read:CDXML@AminoAcidTermini',
  'read:CDXML@ResidueBlockCount': 'see read:CDXML@AminoAcidTermini',
  'read:annotation': 'our CDX reader drops annotation objects',
  'read:arrow@FillType': 'our CDX reader drops FillType "Shaded" (arrows and curves)',
  'read:curve@FillType': 'see read:arrow@FillType',
  'read:curve@Closed': 'our CDX reader drops Closed="yes" on curves',
  'read:color@r': 'ChemDraw\'s code reads a CDXML color channel as value x 255 rounded down, so the 4 decimals our CDX reader writes (0.4980 for 127/255) come back one step darker (126); 5 or more decimals would keep it',
  'read:color@g': 'see read:color@r',
  'read:color@b': 'see read:color@r',
  'read:n@Geometry': 'our CDX reader drops the Geometry of atoms',
  'read:n@LabelSize': 'our CDX reader drops LabelSize on an atom',
  'read:graphic@OvalType': 'our CDX reader turns an OvalType that the library spells as nothing ("Circle Filled" and the like) into "Circle"',
  'read:objecttag@PositioningAngle': 'the sampler writes PositioningAngle as 45 x 65536, but ChemDraw\'s code reads CDXML PositioningAngle in degrees (CDXObjectTag.cpp, DegreesToCdxAngle), so the value overflows; the sampler should write 45',
  'read:templategrid@PaneHeight': 'our CDX reader reads PaneHeight as a coordinate (as cdx:templategrid@PaneHeight)',
  'names:CDXML@NumberResidueBlocks': 'the sampler\'s document has NumberResidueBlocks, which the library does not know (kept from the file as opened)',
  'names:CDXML@ResidueZigZag': 'the sampler\'s document has ResidueZigZag, which the library does not know (kept from the file as opened)',
};

type Way = 'as built' | 'saved' | 'fresh';
interface Seen { key: string; where: string }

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
      if (!rx.ok) { out.opens.push({ key: `cdxml-open:${rx.error}`, where }); continue; }
      if (way !== 'as built') for (const n of unknownNames(xml)) out.names.push({ key: `names:${n}`, where });
      const rc = oracle(cdxmlToCdx(xml), 'cdx', 'cdxml');
      if (!rc.ok) out.opens.push({ key: `cdx-open:${rc.timedOut ? 'timeout' : rc.error}`, where });
      else for (const d of cdxmlDifferences(rx.text, rc.text, latin1)) if (!libraryOnly(d)) out.cdx.push({ key: `cdx:${d.key}`, where: `${where}: ${d.line}` });
      const lib = oracle(xml, 'cdxml', 'cdx');
      if (!lib.ok) { out.opens.push({ key: `cdxml-to-cdx:${lib.error}`, where }); continue; }
      const ry = oracle(cdxToCdxml(lib.bytes), 'cdxml', 'cdxml');
      if (!ry.ok) out.opens.push({ key: `read-open:${ry.error}`, where });
      else for (const d of cdxmlDifferences(rx.text, ry.text, latin1)) if (!libraryOnly(d)) out.read.push({ key: `read:${d.key}`, where: `${where}: ${d.line}` });
    }
  });
  return out;
}

/** The keys of `seen` that are not findings, with examples; and the findings of `prefix` never seen. */
function judge(seen: Seen[], prefix: string): { fresh: string[]; gone: string[] } {
  const byKey = new Map<string, string[]>();
  for (const s of seen) byKey.set(s.key, [...(byKey.get(s.key) ?? []), s.where]);
  const fresh = [...byKey].filter(([k]) => !(k in FINDINGS)).map(([k, w]) => `${k} (${w.length}x), e.g. ${w.slice(0, 3).join(' | ')}`);
  const gone = Object.keys(FINDINGS).filter((k) => k.startsWith(prefix) && !byKey.has(k));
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
    expect(oracle(new Uint8Array([1, 2, 3, 4]), 'cdx', 'cdxml').ok).toBe(false);
  });

  let seen: ReturnType<typeof collect>;
  // (about 30 s: some 400 runs of the library)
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
