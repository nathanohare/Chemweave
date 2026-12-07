// Every text reader of a whole file or report meets hostile input: cut short at every line, counts
// and ids that lie, junk bytes, about 2 MB of repeats, one very long line, a long digit run and
// deep nesting (tests/hostile-input.ts). It must return or refuse with a plain Error within its
// budget. A new reader (an exported read…(text: string) in src/io, src/chem or src/si) is
// registered in READERS with a small, good sample written here, or, when it isn't a whole-file
// reader, listed in NOT_FILE_READERS with why. KNOWN_PROBLEMS holds what the harness found the day
// it began; it only shrinks. See docs/developers.md, Rules for changes ("Hostile input").
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { hostileProblems, hostileVariants, runHostile } from './hostile-input';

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
const CDXML = '<?xml version="1.0" encoding="UTF-8" ?>\n<CDXML>\n<page id="1">\n<fragment id="2">\n<n id="3" p="100 100"/>\n<n id="4" p="114 108"/>\n<n id="5" p="128 100" Element="8"/>\n<b id="6" B="3" E="4"/>\n<b id="7" B="4" E="5"/>\n</fragment>\n</page>\n</CDXML>';
// mass spectra with one scan of two peaks, the arrays written as plain text where the format allows
const MZML = '<?xml version="1.0"?>\n<mzML>\n<run>\n<spectrumList count="1">\n<spectrum index="0" defaultArrayLength="2">\n<cvParam accession="MS:1000511" name="ms level" value="1"/>\n<binaryDataArrayList count="2">\n<binaryDataArray><cvParam accession="MS:1000523" name="64-bit float"/><cvParam accession="MS:1000514" name="m/z array"/><binary>AAAAAAAAR0AAAAAAAABIQA==</binary></binaryDataArray>\n<binaryDataArray><cvParam accession="MS:1000523" name="64-bit float"/><cvParam accession="MS:1000515" name="intensity array"/><binary>AAAAAAAAWUAAAAAAAAAAQA==</binary></binaryDataArray>\n</binaryDataArrayList>\n</spectrum>\n</spectrumList>\n</run>\n</mzML>';
const MZXML = '<?xml version="1.0"?>\n<mzXML>\n<msRun scanCount="1">\n<scan num="1" msLevel="1" peaksCount="2">\n<peaks precision="32" byteOrder="network" pairOrder="m/z-int">QjwAAELIAABCQAAAQAAAAA==</peaks>\n</scan>\n</msRun>\n</mzXML>';
const MZDATA = '<?xml version="1.0"?>\n<mzData>\n<spectrumList count="1">\n<spectrum id="1">\n<mzArrayBinary><data precision="64" endian="little" length="2">AAAAAAAAR0AAAAAAAABIQA==</data></mzArrayBinary>\n<intenArrayBinary><data precision="64" endian="little" length="2">AAAAAAAAWUAAAAAAAAAAQA==</data></intenArrayBinary>\n</spectrum>\n</spectrumList>\n</mzData>';
const xmlNest = (n: number) => '<cml>' + '<molecule>'.repeat(n) + '</molecule>'.repeat(n) + '</cml>';
const jsonNest = (n: number) => '['.repeat(n) + ']'.repeat(n);

interface Reader { entry: string; fn: string; sample: string; nest?: (n: number) => string; depth?: number; args?: unknown[] }
export const READERS: Reader[] = [
  { entry: 'src/io/chem-formats.ts', fn: 'readMolfile', sample: MOL },
  { entry: 'src/io/chem-formats.ts', fn: 'readSdfMols', sample: SDF },
  { entry: 'src/io/chem-formats.ts', fn: 'readRxnFile', sample: RXN },
  { entry: 'src/io/chem-formats.ts', fn: 'readCmlFile', sample: CML, nest: xmlNest, depth: XML_DEPTH },
  { entry: 'src/io/chem-formats.ts', fn: 'readMrv', sample: MRV, nest: xmlNest, depth: XML_DEPTH },
  { entry: 'src/io/chem-formats.ts', fn: 'readKet', sample: KET, nest: jsonNest },
  { entry: 'src/io/chem-formats.ts', fn: 'readChemDoodleJson', sample: CDJSON, nest: jsonNest },
  { entry: 'src/io/cml.ts', fn: 'readCml', sample: CML, nest: xmlNest, depth: XML_DEPTH },
  { entry: 'src/io/sheet-files.ts', fn: 'readSdRecords', sample: SDF },
  { entry: 'src/io/sheet-files.ts', fn: 'readSdf', sample: SDF, args: ['Sheet1'] },
  { entry: 'src/chem/cif.ts', fn: 'readCif', sample: CIF },
  { entry: 'src/io/cdxml.ts', fn: 'readCdxml', sample: CDXML, nest: (n) => '<CDXML>' + '<group>'.repeat(n) + '</group>'.repeat(n) + '</CDXML>', depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzml', sample: MZML, nest: (n) => '<mzML>' + '<run>'.repeat(n) + '</run>'.repeat(n) + '</mzML>', depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzxml', sample: MZXML, nest: (n) => '<mzXML>' + '<scan>'.repeat(n) + '</scan>'.repeat(n) + '</mzXML>', depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMzdata', sample: MZDATA, depth: XML_DEPTH },
  { entry: 'src/si/ms-reports.ts', fn: 'readMgf', sample: MGF },
  { entry: 'src/si/ms-reports.ts', fn: 'readJcamp', sample: JCAMP },
  { entry: 'src/si/ms-reports.ts', fn: 'readTableText', sample: TABLE },
];

/** Exported read…(text: string) functions that aren't whole-file readers, or not registered yet, with why. */
const NOT_FILE_READERS: Record<string, string> = {
  readQmOutput: 'not registered yet: needs a sample output of each program it reads',
  readEcount: 'reads one attribute value',
  readCas: 'reads one short CAS number',
  readSpecies: "reads one text box's text",
  readGridName: 'reads one defined name',
  readXyz: 'needs a 3-D model to fill',
  readAngle: 'reads one setting value',
};

/** What the harness found the day it began (problems there before); it only shrinks. */
const KNOWN_PROBLEMS: Record<string, string[]> = {};

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.ts$/.test(n)) out.push(p);
  }
  return out;
}

describe('hostile input', () => {
  it('every exported text reader is registered or says why not', () => {
    const found = new Set<string>();
    for (const d of ['src/io', 'src/chem', 'src/si']) for (const p of walk(join(ROOT, d))) {
      for (const m of readFileSync(p, 'utf8').matchAll(/^export function (read[A-Z]\w*)\(\s*(?:text|xml|src|input|data)\s*:\s*string\b/gm)) found.add(m[1]);
    }
    const registered = new Set(READERS.map((r) => r.fn));
    expect([...found].filter((f) => !registered.has(f) && !(f in NOT_FILE_READERS)).sort()).toEqual([]);
    // and the lists name only readers that are there
    expect([...registered, ...Object.keys(NOT_FILE_READERS)].filter((f) => !found.has(f)).sort()).toEqual([]);
  });

  for (const r of READERS) {
    it(`${r.fn} (${r.entry}) survives hostile input`, async () => {
      const outcomes = await runHostile(r.entry, r.fn, hostileVariants(r.sample, { nest: r.nest, depth: r.depth }), undefined, r.args);
      // the good sample is read (so the cut and lying versions start from a real file)
      expect(outcomes[0]).toMatchObject({ name: 'the sample', result: 'ok' });
      const known = KNOWN_PROBLEMS[r.fn] ?? [];
      const problems = hostileProblems(outcomes).map((p) => p.replace(/\(\d+ ms\)/, '(slow)'));
      expect(problems.filter((p) => !known.some((k) => p.startsWith(k)))).toEqual([]);
      // a known problem that is gone is taken off the list
      expect(known.filter((k) => !problems.some((p) => p.startsWith(k)))).toEqual([]);
    }, 120_000);
  }

  it('catches each way a reader can break the rule', async () => {
    const v = hostileVariants(MOL);
    const of = async (fn: string) => hostileProblems(await runHostile('tests/hostile-input-fake.ts', fn, v, 1500));
    expect(await of('fine')).toEqual([]);
    expect(await of('refuses')).toEqual([]);
    expect((await of('crashes')).some((p) => p.includes('crashed (TypeError)'))).toBe(true);
    expect((await of('deepRecursion')).some((p) => p.includes('RangeError'))).toBe(true);
    const hang = await of('hangsOnBig');
    expect(hang.some((p) => p.includes('still running'))).toBe(true);
    expect(hang.some((p) => p.includes('not run'))).toBe(true);
  }, 60_000);
});
