// Every text reader of a whole file or report meets hostile input: cut short (at up to 40 lines),
// counts and ids that lie, junk bytes, about 2 MB of repeats, one very long line, a long digit run,
// deep nesting and, where `grow` is given, a well-formed file with 20,000 items
// (tests/hostile-input.ts). It must return or refuse with a plain Error within its budget. Every
// exported read…/parse… function in src/ whose first argument is a string is registered in READERS
// with a small, good sample written here, or listed in NOT_FILE_READERS under why it isn't one.
// KNOWN_PROBLEMS holds what the harness found the day it began; it only shrinks. See
// docs/developers.md, Rules for changes ("Hostile input").
import { describe, expect, it, vi } from 'vitest';
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { hostileProblems, hostileVariants, machineSlowness, REFERENCE_MS, runHostile } from './hostile-input';

const ROOT = join(__dirname, '..');

// Small samples, built here (textbook ethanol; no file made by another program).
const MOL = `ethanol
  sample

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
  2  3  1  0
M  END`;
const SDF = `${MOL}\n>  <NAME>\nethanol\n\n$$$$\n${MOL}\n$$$$\n`;
const RXN = `$RXN\n\n  sample\n\n  1  1\n$MOL\n${MOL}\n$MOL\n${MOL}\n`;
const CML = '<?xml version="1.0"?>\n<cml xmlns="http://www.xml-cml.org/schema">\n<molecule id="m1">\n<atomArray>\n<atom id="a1" elementType="C" x2="0" y2="0"/>\n<atom id="a2" elementType="C" x2="1.3" y2="0.75"/>\n<atom id="a3" elementType="O" x2="2.6" y2="0"/>\n</atomArray>\n<bondArray>\n<bond atomRefs2="a1 a2" order="1"/>\n<bond atomRefs2="a2 a3" order="1"/>\n</bondArray>\n</molecule>\n</cml>';
const MRV = '<cml>\n<MDocument>\n<MChemicalStruct>\n<molecule molID="m1">\n<atomArray atomID="a1 a2 a3" elementType="C C O" x2="0 1.3 2.6" y2="0 0.75 0"/>\n<bondArray>\n<bond atomRefs2="a1 a2" order="1"/>\n<bond atomRefs2="a2 a3" order="1"/>\n</bondArray>\n</molecule>\n</MChemicalStruct>\n</MDocument>\n</cml>';
const KET = JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [{ label: 'C', location: [0, 0, 0] }, { label: 'C', location: [1.3, 0.75, 0] }, { label: 'O', location: [2.6, 0, 0] }], bonds: [{ type: 1, atoms: [0, 1] }, { type: 1, atoms: [1, 2] }] } }, null, 1);
const CDJSON = JSON.stringify({ m: [{ a: [{ x: 0, y: 0 }, { x: 20, y: 10 }, { x: 40, y: 0, l: 8 }], b: [{ b: 0, e: 1 }, { b: 1, e: 2 }] }] }, null, 1);
const CIF = "data_sample\n_cell_length_a 5.000(1)\n_cell_length_b 6.000(2)\n_symmetry_space_group_name_H-M 'P 1'\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 0.1 0.2 0.3\nO1 0.4 0.5 0.6\n;\na text field\n;\n";
const MGF = 'BEGIN IONS\nTITLE=sample\nPEPMASS=47.0491\nCHARGE=1+\nMSLEVEL=1\n47.0491 100\n48.0525 2.2\nEND IONS\n';
const JCAMP = '##TITLE=sample\n##JCAMP-DX=4.24\n##DATA TYPE=MASS SPECTRUM\n##NPOINTS=2\n##PEAK TABLE=(XY..XY)\n47.0491,100 48.0525,2.2\n##END=\n';
const TABLE = 'm/z\tintensity\n47.0491\t100\n48.0525\t2.2\n49.0533\t0.4\n';
// (jsdom's XML parser takes time growing with the square of the depth, about 2.4 s at 4,000 deep, so
// XML is nested 1,500 deep here: deeper nesting is the browser's parser's to meet)
const XML_DEPTH = 1_500;
// (with a bond length and a curved arrow's sweep, for the angles-and-steps variant)
const CDXML = '<?xml version="1.0" encoding="UTF-8" ?>\n<CDXML BondLength="14.4">\n<page id="1">\n<fragment id="2">\n<n id="3" p="100 100"/>\n<n id="4" p="114 108"/>\n<n id="5" p="128 100" Element="8"/>\n<b id="6" B="3" E="4"/>\n<b id="7" B="4" E="5"/>\n</fragment>\n<arrow id="8" Head3D="160 100 0" Tail3D="140 100 0" Center3D="150 100 0" AngularSize="180" ArrowheadHead="Full"/>\n</page>\n</CDXML>';
// mass spectra with one scan of two peaks, the arrays written as plain text where the format allows
const MZML = '<?xml version="1.0"?>\n<mzML>\n<run>\n<spectrumList count="1">\n<spectrum index="0" defaultArrayLength="2">\n<cvParam accession="MS:1000511" name="ms level" value="1"/>\n<binaryDataArrayList count="2">\n<binaryDataArray><cvParam accession="MS:1000523" name="64-bit float"/><cvParam accession="MS:1000514" name="m/z array"/><binary>AAAAAAAAR0AAAAAAAABIQA==</binary></binaryDataArray>\n<binaryDataArray><cvParam accession="MS:1000523" name="64-bit float"/><cvParam accession="MS:1000515" name="intensity array"/><binary>AAAAAAAAWUAAAAAAAAAAQA==</binary></binaryDataArray>\n</binaryDataArrayList>\n</spectrum>\n</spectrumList>\n</run>\n</mzML>';
const MZXML = '<?xml version="1.0"?>\n<mzXML>\n<msRun scanCount="1">\n<scan num="1" msLevel="1" peaksCount="2">\n<peaks precision="32" byteOrder="network" pairOrder="m/z-int">QjwAAELIAABCQAAAQAAAAA==</peaks>\n</scan>\n</msRun>\n</mzXML>';
const MZDATA = '<?xml version="1.0"?>\n<mzData>\n<spectrumList count="1">\n<spectrum id="1">\n<mzArrayBinary><data precision="64" endian="little" length="2">AAAAAAAAR0AAAAAAAABIQA==</data></mzArrayBinary>\n<intenArrayBinary><data precision="64" endian="little" length="2">AAAAAAAAWUAAAAAAAAAAQA==</data></intenArrayBinary>\n</spectrum>\n</spectrumList>\n</mzData>';
// ORCA and Gaussian output, cut to the lines the reader looks for
const ORCA = '                                 *****************\n                                 * O   R   C   A *\n                                 *****************\n\n---------------------------------\nCARTESIAN COORDINATES (ANGSTROEM)\n---------------------------------\n  C      0.000000    0.000000    0.000000\n  O      1.430000    0.000000    0.000000\n\nFINAL SINGLE POINT ENERGY      -154.000000000000\n\n                             ****ORCA TERMINATED NORMALLY****\n';
const GAUSSIAN = ' Entering Gaussian System, Link 0=g16\n #p b3lyp/6-31g(d) opt\n\n                          Standard orientation:\n ---------------------------------------------------------------------\n Center     Atomic      Atomic             Coordinates (Angstroms)\n Number     Number       Type             X           Y           Z\n ---------------------------------------------------------------------\n      1          6           0        0.000000    0.000000    0.000000\n      2          8           0        1.430000    0.000000    0.000000\n ---------------------------------------------------------------------\n SCF Done:  E(RB3LYP) =  -154.000000000     A.U. after   10 cycles\n Normal termination of Gaussian 16\n';
const BIBTEX = '@article{doe2020,\n  author = {Doe, Jane and Roe, Richard},\n  title = {A Sample Title},\n  journal = {J. Sample},\n  year = {2020},\n  volume = {1},\n  pages = {1--2}\n}\n';
const RIS = 'TY  - JOUR\nAU  - Doe, Jane\nAU  - Roe, Richard\nTI  - A Sample Title\nJO  - J. Sample\nPY  - 2020\nVL  - 1\nSP  - 1\nEP  - 2\nER  - \n';
const CSV = 'name,m/z\nethanol,47.0491\n"a, quoted ""cell"" here",48.0525\n';
const TSV = 'name\tm/z\nethanol\t47.0491\nmethanol\t33.0335\n';
const EXCEL_TABLE = '<meta name=ProgId content=Excel.Sheet><style>.xl65 {font-weight:700;} td.xl66 {color:red;}</style><table>\n<tr><td class=xl65>name</td><td class=xl66>m/z</td></tr>\n<tr><td>ethanol</td><td>47.0491</td></tr>\n</table>';
const PEAKS = '1H NMR (400 MHz, CDCl3) δ 3.69 (q, J = 7.0 Hz, 2H), 1.22 (t, J = 7.0 Hz, 3H). 13C NMR (101 MHz, CDCl3) δ 58.3, 18.4.';
// an SVG declaring its namespace as an entity, as drawing programs write them (written here by hand)
const SVG_ENTITIES = '<?xml version="1.0"?>\n<!DOCTYPE svg [\n<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n<!ATTLIST svg id CDATA #IMPLIED>\n]>\n<svg xmlns="&ns_svg;" width="10" height="10">\n<rect width="4" height="2"/>\n<text>&#169; Example Lab</text>\n</svg>\n';
const CHANGELOG = '# Changelog\n\n## 0.1.2 (2020-01-02)\n\n### Highlights\n\n- Canvas: Undo works.\n\n### Fixed\n\n- **Canvas:** Undo works. Fixes [#1](https://example.com/1). (#2)\n- …and 3 more\n\n## 0.1.1 (2020-01-01)\n\n### Added\n\n- Help: a list. (#1)\n';
const FORMULA = 'SUM(A1:B2)*2+IF(C1>0,AVERAGE(D1:D9),-1)&"text"';

/** A chain of n carbons with 2-D places, as a molfile (V2000 counts hold up to 999 atoms). */
function molOf(n: number): string {
  const atoms = Array.from({ length: n }, (_, i) => `${(i * 1.3).toFixed(4).padStart(10)}${(i % 2 ? 0.75 : 0).toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`);
  const bonds = Array.from({ length: n - 1 }, (_, i) => `${String(i + 1).padStart(3)}${String(i + 2).padStart(3)}  1  0`);
  return `chain\n  sample\n\n${String(n).padStart(3)}${String(n - 1).padStart(3)}  0  0  0  0  0  0  0  0999 V2000\n${atoms.join('\n')}\n${bonds.join('\n')}\nM  END`;
}
const cmlOf = (n: number) => `<cml xmlns="http://www.xml-cml.org/schema"><molecule id="m1"><atomArray>${Array.from({ length: n }, (_, i) => `<atom id="a${i + 1}" elementType="C" x2="${i * 1.3}" y2="${i % 2 ? 0.75 : 0}"/>`).join('')}</atomArray><bondArray>${Array.from({ length: n - 1 }, (_, i) => `<bond atomRefs2="a${i + 1} a${i + 2}" order="1"/>`).join('')}</bondArray></molecule></cml>`;
const mrvOf = (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `a${i + 1}`);
  return `<cml><MDocument><MChemicalStruct><molecule molID="m1"><atomArray atomID="${ids.join(' ')}" elementType="${ids.map(() => 'C').join(' ')}" x2="${ids.map((_, i) => i * 1.3).join(' ')}" y2="${ids.map((_, i) => (i % 2 ? 0.75 : 0)).join(' ')}"/><bondArray>${ids.slice(1).map((id, i) => `<bond atomRefs2="a${i + 1} ${id}" order="1"/>`).join('')}</bondArray></molecule></MChemicalStruct></MDocument></cml>`;
};
const ketOf = (n: number) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: Array.from({ length: n }, (_, i) => ({ label: 'C', location: [i * 1.3, i % 2 ? 0.75 : 0, 0] })), bonds: Array.from({ length: n - 1 }, (_, i) => ({ type: 1, atoms: [i, i + 1] })) } });
const cdjsonOf = (n: number) => JSON.stringify({ m: [{ a: Array.from({ length: n }, (_, i) => ({ x: i * 20, y: i % 2 ? 10 : 0 })), b: Array.from({ length: n - 1 }, (_, i) => ({ b: i, e: i + 1 })) }] });
const cdxmlOf = (n: number) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML><page id="1"><fragment id="2">${Array.from({ length: n }, (_, i) => `<n id="${i + 10}" p="${100 + i * 14} ${i % 2 ? 108 : 100}"/>`).join('')}${Array.from({ length: n - 1 }, (_, i) => `<b id="${n + i + 10}" B="${i + 10}" E="${i + 11}"/>`).join('')}</fragment></page></CDXML>`;
const mgfOf = (n: number) => `BEGIN IONS\nTITLE=big\nPEPMASS=47.0491\n${Array.from({ length: n }, (_, i) => `${(40 + i * 0.01).toFixed(4)} ${(i % 97) + 1}`).join('\n')}\nEND IONS\n`;
const cifOf = (n: number) => `data_big\n_cell_length_a 5.0\nloop_\n_atom_site_label\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\n${Array.from({ length: n }, (_, i) => `C${i + 1} ${(i % 100) / 100} 0.2 0.3`).join('\n')}\n`;
const bibOf = (n: number) => Array.from({ length: n }, (_, i) => BIBTEX.replace('doe2020', `doe${i}`)).join('\n');
const rowsOf = (sep: string) => (n: number) => Array.from({ length: n }, (_, i) => `c${i}${sep}${i}`).join('\n');

const xmlNest = (n: number) => '<cml>' + '<molecule>'.repeat(n) + '</molecule>'.repeat(n) + '</cml>';
const jsonNest = (n: number) => '['.repeat(n) + ']'.repeat(n);
const mzmlOf = (n: number) => {
  const one = /<spectrum [\s\S]*<\/spectrum>/.exec(MZML)![0];
  return MZML.replace(/<spectrumList count="1">[\s\S]*<\/spectrumList>/, `<spectrumList count="${n}">${Array.from({ length: n }, (_, i) => one.replace('index="0"', `index="${i}"`)).join('')}</spectrumList>`);
};

interface Reader { entry: string; fn: string; sample: string; name?: string; nest?: (n: number) => string; depth?: number; grow?: (n: number) => string; growTo?: number; bigBytes?: number; args?: unknown[] }
export const READERS: Reader[] = [
  // (one value of a compound's record, from PubChem's sources)
  { entry: 'src/chem/source-values.ts', fn: 'readVaporPressure', sample: 'Vapor pressure = 3.2 kPa (24 mm Hg) at 25 °C; 10-7 mm Hg @ 20 °C' },
  { entry: 'src/io/chem-formats.ts', fn: 'readMolfile', sample: MOL, grow: molOf, growTo: 999 },
  { entry: 'src/io/chem-formats.ts', fn: 'readSdfMols', sample: SDF },
  { entry: 'src/io/chem-formats.ts', fn: 'readRxnFile', sample: RXN },
  { entry: 'src/io/chem-formats.ts', fn: 'readCmlFile', sample: CML, nest: xmlNest, depth: XML_DEPTH, grow: cmlOf },
  { entry: 'src/io/chem-formats.ts', fn: 'readMrv', sample: MRV, nest: xmlNest, depth: XML_DEPTH, grow: mrvOf },
  { entry: 'src/io/chem-formats.ts', fn: 'readKet', sample: KET, nest: jsonNest, grow: ketOf },
  { entry: 'src/io/chem-formats.ts', fn: 'readChemDoodleJson', sample: CDJSON, nest: jsonNest, grow: cdjsonOf },
  { entry: 'src/io/cml.ts', fn: 'readCml', sample: CML, nest: xmlNest, depth: XML_DEPTH, grow: cmlOf },
  // (an SVG's DOCTYPE read by hand, withSvgEntities, before the browser's parser)
  { entry: 'src/io/xml.ts', fn: 'parseSvgText', sample: SVG_ENTITIES },
  { entry: 'src/io/sheet-files.ts', fn: 'readSdRecords', sample: SDF },
  { entry: 'src/io/sheet-files.ts', fn: 'readSdf', sample: SDF, args: ['Sheet1'] },
  { entry: 'src/io/sheet-files.ts', fn: 'parseSdf', sample: SDF },
  // (the list of changes and a release's notes, read from GitHub)
  { entry: 'src/whats-new.ts', fn: 'readChangelog', sample: CHANGELOG },
  { entry: 'src/whats-new.ts', fn: 'readNotes', sample: CHANGELOG, args: ['0.1.2'] },
  // (the tags a resonance hybrid's bonds and atoms are kept in)
  { entry: 'src/chem/hybrid.ts', fn: 'readHybridBond', sample: '{"order":2,"drawn":1.5}', args: [1.5] },
  { entry: 'src/chem/hybrid.ts', fn: 'readHybridAtom', sample: '{"charge":-1,"radical":"doublet","file":-1,"z":8}', args: [8, -1] },
  // (what was seen of a shared SI project)
  { entry: 'src/si/share/review.ts', fn: 'readSeen', sample: '{"base":{"PC_1.1":4},"cards":{"c-1|yield":{"PC_1.1":6}}}', nest: jsonNest },
  { entry: 'src/chem/cif.ts', fn: 'readCif', sample: CIF, grow: cifOf },
  { entry: 'src/io/cdxml.ts', fn: 'readCdxml', sample: CDXML, nest: (n) => '<CDXML>' + '<group>'.repeat(n) + '</group>'.repeat(n) + '</CDXML>', depth: XML_DEPTH, grow: cdxmlOf },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzml', sample: MZML, nest: (n) => '<mzML>' + '<run>'.repeat(n) + '</run>'.repeat(n) + '</mzML>', depth: XML_DEPTH, grow: mzmlOf, growTo: 5_000 },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzxml', sample: MZXML, nest: (n) => '<mzXML>' + '<scan>'.repeat(n) + '</scan>'.repeat(n) + '</mzXML>', depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzdata', sample: MZDATA, depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMgf', sample: MGF, grow: mgfOf },
  { entry: 'src/si/ms-reports.ts', fn: 'readJcamp', sample: JCAMP },
  { entry: 'src/si/ms-reports.ts', fn: 'readTableText', sample: TABLE, grow: rowsOf('\t') },
  { entry: 'src/si/ms-reports.ts', fn: 'parseReportText', sample: TABLE },
  { entry: 'src/chem/qm-output.ts', fn: 'readQmOutput', name: 'ORCA', sample: ORCA },
  { entry: 'src/chem/qm-output.ts', fn: 'readQmOutput', name: 'Gaussian', sample: GAUSSIAN },
  { entry: 'src/chem/axial.ts', fn: 'readMol', sample: MOL, grow: molOf, growTo: 999 },
  { entry: 'src/chem/stereo.ts', fn: 'readCtab', sample: MOL, grow: molOf, growTo: 999 },
  { entry: 'src/chem/reaction-io.ts', fn: 'parseRxn', sample: RXN },
  { entry: 'src/chem/nmr/check.ts', fn: 'parsePeakLists', sample: PEAKS },
  { entry: 'src/chem/nmr/check.ts', fn: 'parsePeakReport', sample: PEAKS },
  { entry: 'src/si/nmr.ts', fn: 'readPeaks', sample: PEAKS },
  { entry: 'src/document/references.ts', fn: 'parseBibtex', sample: BIBTEX, nest: (n) => `@article{k, title = ${'{'.repeat(n)}x${'}'.repeat(n)}}`, grow: bibOf, growTo: 5_000 },
  { entry: 'src/document/references.ts', fn: 'parseRis', sample: RIS },
  { entry: 'src/library/online.ts', fn: 'parseZoteroLink', sample: '{"library":"users/1","key":"example","version":4}', nest: jsonNest },
  { entry: 'src/sheet/csv.ts', fn: 'parseDelimited', sample: CSV, grow: rowsOf(',') },
  { entry: 'src/sheet/csv.ts', fn: 'parsePasted', sample: TSV, grow: rowsOf('\t') },
  { entry: 'src/io/table-clip.ts', fn: 'parseTextTable', sample: TSV, grow: rowsOf('\t') },
  // (jsdom's HTML parser takes about 3 s for 2 MB here, all of it before the reader runs, and more on
  // the Checks machines; a browser parses it in a few milliseconds, so the repeats are 300 KB)
  { entry: 'src/io/table-clip.ts', fn: 'parseHtmlTable', sample: EXCEL_TABLE, bigBytes: 300_000, nest: (n) => '<table><tr><td>' + '<div>'.repeat(n) + 'x' + '</div>'.repeat(n) + '</td></tr></table>', depth: XML_DEPTH },
  // a formula read from a workbook (Excel allows 8,192 characters, so about 4,000 brackets deep)
  { entry: 'src/sheet/formula.ts', fn: 'parseFormula', sample: FORMULA, nest: (n) => '('.repeat(n) + '1' + ')'.repeat(n), depth: 4_000 },
];

/**
 * Exported read…/parse… functions taking a string first that aren't whole-file text readers, under
 * why (by file#name). A binary reader's string is a file name: tests/hostile-input.ts reads text only.
 */
const NOT_FILE_READERS: Record<string, string[]> = {
  'binary file reader (its string is the file name; the bytes come next)': [
    'src/si/ms-read.ts#readFile', 'src/si/ms-read.ts#readPdf', 'src/si/ms-read.ts#readDocx', 'src/si/ms-read.ts#readCdxml',
    'src/si/si-import-read.ts#readSiFile', 'src/si/si-import-read.ts#readSiDocx', 'src/si/si-import-read.ts#readSiDocxSteps', 'src/si/si-import-read.ts#readSiPdf',
    'src/cli/ops.ts#readDrawings', 'src/cli/office.ts#readOffice', 'src/io/batch-convert.ts#readBatchFile', 'src/io/ole-object.ts#readEmbedded',
  ],
  'reads a path from disk, not what is in the file': [
    'src/cli/tool-args.ts#readInput', 'src/cli/figure-tools.ts#readOne', 'src/io/files.ts#readOpenedPath', 'src/io/files.ts#readPath', 'src/io/files.ts#readStamped', 'src/fonts.ts#readFontFile',
  ],
  "Chemweave's own JSON file or setting, read with JSON.parse (not registered yet: needs a sample of each)": [
    'src/settings.ts#parseSettings', 'src/si/pyjson.ts#parsePyJson', 'src/si/custom-text.ts#parseCustomText', 'src/si/preview-format.ts#parsePreviewFormats',
    'src/si/flag-threads.ts#parseFlagFile', 'src/si/si-styles.ts#parseStyleLooks', 'src/library/file-index.ts#parseIndex', 'src/library/library.ts#parseLibrary',
    'src/io/workspace-file.ts#parseWorkspace', 'src/keep/shared.ts#parseLock', 'src/keep/restart.ts#parseRestart', 'src/keep/recovery.ts#parseSession',
  ],
  'a reply from a web service or an AI model': ['src/chem/names.ts#parseReply', 'src/ai/assistant.ts#parseAnswer', 'src/recognise/reader.ts#parseAiAnswer', 'src/ai/ink-read.ts#readInkAnswer'],
  'wraps another registered reader or the browser parser': ['src/document/references.ts#parseReferenceText', 'src/si/ms-read.ts#parseXml', 'src/io/xml.ts#parseNoDoctype'],
  'one piece of an SI paragraph, already cut from the file': [
    'src/si/si-import.ts#parseHrms', 'src/si/si-import.ts#parseIr', 'src/si/si-import.ts#parseRf', 'src/si/si-import.ts#parseYield', 'src/si/si-import.ts#parseMp',
    'src/si/si-import.ts#parseRotation', 'src/si/rotation-text.ts#readRotationBrackets', 'src/si/si-import.ts#parseEa', 'src/si/si-import.ts#parseDr', 'src/si/si-import.ts#parseEe', 'src/si/si-import.ts#parseCcdc',
    'src/si/si-import.ts#parseData', 'src/si/si-import.ts#parseCompound', 'src/si/si-import-refs.ts#parseReference', 'src/si/ms-parse.ts#parseValues',
    'src/si/chem.ts#parseFormula', 'src/si/chem.ts#parseMFormulaAndCharge', 'src/si/chem.ts#parseAdduct', 'src/si/source-map.ts#parseSrc', 'src/si/markup.ts#parseMarkup',
  ],
  'one attribute, field code, tag or setting value from a file': [
    'src/warnings/control.ts#readIgnored',
    'src/sheet/page-setup.ts#readHeaderFooter', 'src/sheet/array-formulas.ts#readFileFormula', 'src/chem/label-marks.ts#readMark', 'src/chem/orbitals.ts#readAngle',
    'src/chem/ecount-settings.ts#parseType', 'src/io/cdxml.ts#readEcount', 'src/io/ole-kept.ts#readOleIds', 'src/io/xlsx-view.ts#readTextRotation',
    'src/io/xlsx-relocate.ts#readGridName', 'src/io/xlsx-print.ts#readBlock', 'src/page-grid.ts#readPageTag', 'src/deck/canvas.ts#readCanvasTag',
    'src/text/chemdraw-text.ts#parseTextTag', 'src/io/cdxml-table.ts#parseTableTag', 'src/document/live-cites.ts#readCiteField', 'src/document/live-cites.ts#readMendeleyTag',
    'src/document/revisions.ts#parseRev', 'src/document/revisions.ts#parseFmt', 'src/document/fields.ts#parseFieldInstr', 'src/document/index-toa.ts#parseXe',
    'src/document/index-toa.ts#parseTa', 'src/document/index-toa.ts#parseIndex', 'src/document/index-toa.ts#parseToa', 'src/document/toc.ts#parseToc', 'src/render/vector.ts#parseFont',
    'src/render/vector.ts#readColor', 'src/render/vector.ts#parseColor', 'src/io/docx-table-styles.ts#readTableStyle', 'src/si/flag-threads.ts#parseAnchor',
    'src/recognise/to-drawing.ts#parseSymbol',
  ],
  'a short value a person types (a box, a cell, a command)': [
    'src/editor/guides.ts#parseGuideLength', 'src/editor/keymap.ts#parseAction', 'src/sheet/units.ts#readWithUnit', 'src/sheet/validation.ts#readDate',
    'src/sheet/validation.ts#readTime', 'src/sheet/refs.ts#parseCellRef', 'src/sheet/refs.ts#parseRange', 'src/sheet/values.ts#readTyped', 'src/sheet/dates.ts#readDateTime',
    'src/chem/biopolymer.ts#parsePeptide', 'src/chem/compound-numbers.ts#parseIdStart', 'src/chem/hrms.ts#parseAdduct', 'src/chem/crystal.ts#parseSymop',
    'src/chem/cas.ts#readCas', 'src/chem/labels.ts#parseSmiles', 'src/chem/species.ts#readSpecies', 'src/chem/species.ts#readReagent', 'src/ui/sheet-format-ui.ts#parseRanges',
    'src/ui/sheet-page-ui.ts#readRanges', 'src/ui/para-rows.ts#parseLength', 'src/design/dsplit.ts#parseIon', 'src/design/mo.ts#parseMarkup',
    'src/design/timescale.ts#parseTaskLine', 'src/design/diagrams.ts#parseOutline', 'src/design/plates.ts#parseMarks', 'src/library/online.ts#parsePmids',
    'src/library/library.ts#parseTags', 'src/kb/tables.ts#parseUserTable', 'src/document/math.ts#parseMath', 'src/deck/outline.ts#parseOutline',
    'src/print-job.ts#parsePageRange', 'src/cli/engine.ts#parseName', 'src/cli/ops.ts#readStructureText', 'src/io/pdf-fallback.ts#parseRanges',
  ],
  "one shape already parsed from an Office file (its string is the shape's name; damaged ones are in tests/page-ink.test.ts)": ['src/io/ink-xml.ts#readInkXml'],
  "fills a 3-D model the app built, from xtb's output for it (a line count that doesn't match is refused)": ['src/chem/xtb.ts#readXyz'],
};

/** What the harness found the day it began (problems there before); it only shrinks. */
const KNOWN_PROBLEMS: Record<string, string[]> = {
  // the formula parser recurses once per bracket: 4,000 deep fills a 1 MB stack
  parseFormula: ['nested 4,000 deep: crashed (RangeError)'],
};

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === 'vendor' || n === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(n) && !/\.d\.ts$/.test(n)) out.push(p);
  }
  return out;
}

/** Exported read…/parse… functions (declared, async or arrow) whose first argument is a string, as file#name. */
export function readerNames(path: string, code: string): string[] {
  const re = /^export (?:(?:async )?function |const )((?:read|parse)[A-Z]\w*)\s*(?:=\s*(?:async\s*)?)?\(\s*\w+\??\s*:\s*string\b(?!\s*\[)/gm;
  return [...code.matchAll(re)].map((m) => `${path}#${m[1]}`);
}

describe('hostile input', () => {
  it('every exported text reader is registered or says why not', () => {
    const found = new Set<string>();
    for (const p of walk(join(ROOT, 'src'))) for (const k of readerNames(relative(ROOT, p).replace(/\\/g, '/'), readFileSync(p, 'utf8'))) found.add(k);
    const registered = new Set(READERS.map((r) => `${r.entry}#${r.fn}`));
    const listed = Object.values(NOT_FILE_READERS).flat();
    expect([...found].filter((f) => !registered.has(f) && !listed.includes(f)).sort()).toEqual([]);
    // and the lists name only readers that are there, once
    expect([...registered, ...listed].filter((f) => !found.has(f)).sort()).toEqual([]);
    expect(listed.filter((f, i) => listed.indexOf(f) !== i || registered.has(f))).toEqual([]);
  });

  it('finds readers written each way', () => {
    expect(readerNames('src/a.ts', 'export function readA(text: string) {}\nexport async function readB(t?: string) {}\nexport const parseC = (raw: string) => 1;\nexport const readD = async (s: string): Promise<void> => {};\nexport function readE(xs: string[]) {}\nfunction readF(text: string) {}'))
      .toEqual(['src/a.ts#readA', 'src/a.ts#readB', 'src/a.ts#parseC', 'src/a.ts#readD']);
  });

  it('makes the decimal and angle variants (#1163, #1165, #1166)', () => {
    const sample = '<a:arc stAng="5400000" swAng="-90" wR="3"/> <b AngularSize="1.5" BondLength="14.4"/> {"rotation": 30, "x": 2.25}';
    const v = Object.fromEntries(hostileVariants(sample).map((x) => [x.name, x.text]));
    expect(v['angles and steps past many turns']).toBe('<a:arc stAng="1e15" swAng="1e15" wR="3"/> <b AngularSize="1e15" BondLength="1e15"/> {"rotation": 1e15, "x": 2.25}');
    expect(v['huge decimals']).toBe(sample.replace('1.5', '1e300').replace('14.4', '1e300').replace('2.25', '1e300'));
    expect(v['Infinity for decimals']).toContain('AngularSize="Infinity"');
    expect(v['tiny decimals']).toContain('"x": 1e-300');
  });

  it('has registered samples the angle variant changes', () => {
    const changed = READERS.filter((r) => hostileVariants(r.sample).find((x) => x.name === 'angles and steps past many turns')!.text !== r.sample).map((r) => r.fn);
    expect(changed).toContain('readCdxml');
  });

  for (const r of READERS) {
    it(`${r.fn}${r.name ? ` (${r.name})` : ''} (${r.entry}) survives hostile input`, async () => {
      const outcomes = await runHostile(r.entry, r.fn, hostileVariants(r.sample, { nest: r.nest, depth: r.depth, grow: r.grow, growTo: r.growTo, bigBytes: r.bigBytes }), undefined, r.args);
      // scripts/apply-outside-patch.mjs reads each reader's outcomes before and after a patch
      if (process.env.HOSTILE_OUTCOMES) appendFileSync(process.env.HOSTILE_OUTCOMES, `${JSON.stringify({ reader: `${r.entry}#${r.fn}${r.name ? ` (${r.name})` : ''}`, outcomes: outcomes.map((o) => ({ name: o.name, result: o.result.replace(/\(\d+ ms\)/, '(slow)'), ...(o.out ? { out: o.out } : {}) })) })}\n`);
      // the good sample is read (so the cut and lying versions start from a real file)
      expect(outcomes[0]).toMatchObject({ name: 'the sample', result: 'ok' });
      const known = KNOWN_PROBLEMS[r.fn] ?? [];
      const problems = hostileProblems(outcomes).map((p) => p.replace(/\(\d+ ms\)/, '(slow)'));
      expect(problems.filter((p) => !known.some((k) => p.startsWith(k)))).toEqual([]);
      // a known problem that is gone is taken off the list
      expect(known.filter((k) => !problems.some((p) => p.startsWith(k)))).toEqual([]);
    }, 120_000);
  }

  it('says why nothing ran when the reader fails to load', async () => {
    const r = await runHostile('tests/hostile-input-fake-broken.ts', 'fine', hostileVariants('x'), 1500);
    expect(r[0].result).toMatch(/^not run \(the reader failed to load: /);
    expect(r.every((o) => o.result === r[0].result)).toBe(true);
  });

  it('catches each way a reader can break the rule', async () => {
    const v = hostileVariants(MOL);
    const of = async (fn: string) => hostileProblems(await runHostile('tests/hostile-input-fake.ts', fn, v, 1500, [], () => 1));
    expect(await of('fine')).toEqual([]);
    expect(await of('refuses')).toEqual([]);
    expect((await of('crashes')).some((p) => p.includes('crashed (TypeError)'))).toBe(true);
    expect((await of('deepRecursion')).some((p) => p.includes('RangeError'))).toBe(true);
    const hang = await of('hangsOnBig');
    expect(hang.some((p) => p.includes('still running'))).toBe(true);
    expect(hang.some((p) => p.includes('not run (stopped'))).toBe(true);
    // slower than the budget but finished: reported, and the run goes on
    const slow = await of('slow');
    expect(slow.some((p) => p.includes('too slow'))).toBe(true);
    expect(slow.some((p) => p.includes('not run'))).toBe(false);
    // a promise is awaited, and what it rejects with is judged like a throw
    expect((await of('rejects')).some((p) => p.includes('crashed (TypeError)'))).toBe(true);
  }, 60_000);

  it('gives a slower machine a longer budget, up to a limit, and never a shorter one', async () => {
    expect([0, REFERENCE_MS / 2, REFERENCE_MS * 1.4, REFERENCE_MS * 2.5, REFERENCE_MS * 100].map((took) => machineSlowness(took))).toEqual([1, 1, 1, 2.5, 4]);
    expect(machineSlowness()).toBeGreaterThanOrEqual(1);
    const v = hostileVariants('x'), of = async (fn: string, slower?: number) => hostileProblems(await runHostile('tests/hostile-input-fake.ts', fn, v, 1000, [], slower ? () => slower : undefined));
    // (1.7 s: over 1 s, within four times that)
    expect((await of('slow', 1)).some((p) => /too slow|still running/.test(p))).toBe(true);
    expect(await of('slow', 4)).toEqual([]);
    // (measured when nothing else is said: a clock that runs a hundred times faster here, not in the reader's worker, is a slow machine)
    const now = performance.now.bind(performance), clock = vi.spyOn(performance, 'now').mockImplementation(() => now() * 100);
    try { expect(await of('slow')).toEqual([]); } finally { clock.mockRestore(); }
    // (a hang is stopped on a slow machine too)
    expect((await of('hangsOnBig', 4)).some((p) => p.includes('still running'))).toBe(true);
  }, 60_000);
});
