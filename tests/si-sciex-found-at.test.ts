// The accurate-mass tables of SCIEX's programs (SCIEX OS, MasterView) name the measured m/z "Found At Mass"
// and the calculated one "Precursor Mass" or "Extraction Mass".
import { describe, expect, it } from 'vitest';
import { parseReportText, readBytes, type ReportData } from '../src/si/ms-reports';

// (no source needed: caffeine's [M+H]+ 195.0877 and a made-up measured value; the test is about which column each is read from)
const masses = (d: ReportData): unknown => ({ mz: d.mz, measured: [...d.measured], calculated: d.calculated });
const WANT = { mz: [195.088], measured: [195.088], calculated: [195.0877] };
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('an m/z in a "Found At Mass" column', () => {
  it('is the measured one of a CSV table', () => {
    expect(masses(readBytes(bytes('Component Name,Actual Concentration,Precursor Mass,Found At Mass,Mass Error (ppm),Found At RT,Area\nCaffeine,N/A,195.0877,195.0880,1.5,0.51,250000'), 'a.csv'))).toEqual(WANT);
  });

  it('is so with a unit, tabs or a PDF\'s spaces', () => {
    expect(masses(readBytes(bytes('Name\tExtraction Mass (Da)\tFound At Mass (Da)\tError (ppm)\tIntensity\nCaffeine\t195.0877\t195.0880\t1.5\t250000'), 'a.txt'))).toEqual(WANT);
    expect(masses(parseReportText('Component Name Precursor Mass Found At Mass Mass Error (ppm) Area\nCaffeine 195.0877 195.0880 1.5 250000'))).toEqual(WANT);
  });

  it('leaves a retention time "Found At RT" alone', () => {
    expect(readBytes(bytes('Name,Found At Mass,Found At RT\nCaffeine,195.0880,100.512'), 'a.csv').mz).toEqual([195.088]);
  });
});
