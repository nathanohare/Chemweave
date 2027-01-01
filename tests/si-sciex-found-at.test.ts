// The accurate-mass tables of SCIEX's programs (SCIEX OS, MasterView) name the measured m/z "Found At Mass"
// and the calculated one "Precursor Mass" or "Extraction Mass".
import { describe, expect, it } from 'vitest';
import { chooseMatch, differsMessage, parseReportText, readBytes, type ReportData } from '../src/si/ms-reports';

// Caffeine, C8H10N4O2: monoisotopic mass 194.0804 (PubChem CID 2519), so [M+H]+ is 195.0877 with the proton's 1.0073 (CODATA 2018).
// (no source needed: 195.0880 and 195.0878 are made-up measured values; the test is about which column each is read from)
const masses = (d: ReportData): unknown => ({ mz: d.mz, measured: [...d.measured], calculated: d.calculated });
const WANT = { mz: [195.088], measured: [195.088], calculated: [195.0877] };
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

// (no source needed: made-up measured values, read back)
describe('an m/z in a "Found At Mass" column', () => {
  it('is the measured one of a CSV table', () => {
    expect(masses(readBytes(bytes('Component Name,Actual Concentration,Precursor Mass,Found At Mass,Mass Error (ppm),Found At RT,Area\nCaffeine,N/A,195.0877,195.0880,1.5,0.51,250000'), 'a.csv'))).toEqual(WANT);
  });

  // (no source needed: made-up measured values, read back)
  it('is so with a unit, tabs or a PDF\'s spaces', () => {
    expect(masses(readBytes(bytes('Name\tExtraction Mass (Da)\tFound At Mass (Da)\tError (ppm)\tIntensity\nCaffeine\t195.0877\t195.0880\t1.5\t250000'), 'a.txt'))).toEqual(WANT);
    expect(masses(parseReportText('Component Name Precursor Mass Found At Mass Mass Error (ppm) Area\nCaffeine 195.0877 195.0880 1.5 250000'))).toEqual(WANT);
  });

  // (no source needed: made-up measured values, read back)
  it('leaves a retention time "Found At RT" alone', () => {
    expect(readBytes(bytes('Name,Found At Mass,Found At RT\nCaffeine,195.0880,100.512'), 'a.csv').mz).toEqual([195.088]);
    // (no source needed: made-up measured values, read back)
    for (const [head, row] of [['Precursor Mass Found At Mass Mass Error (ppm) Found At RT Area', '195.0877 195.0880 1.5 612.345 250000'], ['Precursor Mass Found At Mass Found At RT', '195.0877 195.0880 5.12']]) {
      expect([...parseReportText(`Component Name ${head}\nCaffeine ${row}`).measured]).toEqual([195.088]);
    }
    // (no source needed: made-up measured values, read back)
    // (a retention time in seconds before a mass: which numbers are the masses can't be told)
    for (const [head, row] of [['Precursor Mass RT (s) Found At Mass', '195.0877 612.345 195.0880'], ['RT (s) Precursor Mass Found At Mass Area', '612.345 195.0877 195.0880 250000'], ['Conc RT (s) Precursor Mass Found At Mass', '0.50 612.345 195.0877 195.0880']]) {
      const got = parseReportText(`Component Name ${head}\nCaffeine ${row}`);
      expect([[...got.measured], got.calculated]).toEqual([[], []]);
    }
    // (no source needed: made-up measured values, read back; the time is plain here, and the last number an area)
    expect([...parseReportText('Name RT (min) Precursor Mass Found At Mass Area\nCaffeine 5.12 195.0877 195.0880 1234.567').measured]).toEqual([195.088]);
    expect([...parseReportText('Peak RT (min) Calcd m/z Found m/z Area\n1 5.12 195.0877 195.0880 1234.567').measured]).toEqual([195.088]);
    expect([...parseReportText('Component Name Precursor Mass RT (min) Found At Mass\nCaffeine 195.0877 5.12 195.0880').measured]).toEqual([195.088]);
  });

  // (no source needed: made-up measured values, read back)
  it('leaves "found at RT" in a sentence a word for what was measured', () => {
    expect(masses(parseReportText('Calcd for [M+H]+ 195.0877.\nFound at RT 5.12 min: 195.0880'))).toEqual(WANT);
  });

  it('is surely measured when it nearly equals the calculated one, as in a "Found Mass" column', () => {
    // (no source needed: made-up measured values, read back)
    const peaks = [{ mz: 195.0877, abundance: 100, formula: 'C8H11N4O2', mono: true }] as Parameters<typeof chooseMatch>[1];
    for (const name of ['Found Mass', 'Found At Mass']) {
      const match = chooseMatch([readBytes(bytes(`Component Name,Precursor Mass,${name},Area\nCaffeine,195.0877,195.0878,250000`), 'a.csv')], peaks, 10);
      expect([match?.mz, match?.unsure ?? false]).toEqual([195.0878, false]);
      expect(differsMessage({ found: '195.0950' }, match, 10)).toMatch(/ppm/);
    }
  });
});
