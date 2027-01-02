// @vitest-environment jsdom
//
// SI Project (coordination batch 3042): an exact mass printed with a thousands comma, and a mass
// spectrum reported with no "HRMS" in front of it.
//
// The reports are written by hand for these tests. Only the text is read: nothing here checks a
// chemistry value the program works out. The masses that do stand for a compound are:
// fullerene C60, PubChem CID 123591, whose dimer cation [C60]₂+ is 1439.9995 (as
// tests/si-hrms-lowered-count.test.ts cites it); and caffeine C8H10N4O2, PubChem CID 2519, of
// monoisotopic mass 194.0804, so its protonated ion C8H11N4O2+ is 195.0877.
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';

const readData = (text: string): I.ImportedCompound => { const c = I.newCompound('2a', ''); I.parseData(text, c); return c; };

describe('Import SI, masses with a thousands comma', () => {
  const hrms = (text: string): unknown[] => { const [v, calcd] = I.parseHrms(text); return [v.found ?? null, calcd]; };

  it('reads a mass whose thousands are a comma apart, and stores it as a plain number', () => {
    // (sources: fullerene and caffeine, as the file's head cites them; the measured value differs from the calculated one in its last digits, as a measurement does)
    expect(hrms('HRMS (MALDI-TOF) m/z calcd for [C60]₂+ 1,439.9995, found 1,439.9991.')).toEqual(['1439.9991', '1439.9995']);
    // (a measured mass printed first, with the calculated one after it)
    expect(hrms('HRMS (MALDI-TOF) m/z 1,439.9991 found, 1,439.9995 calcd for [C60]₂+.')).toEqual(['1439.9991', '1439.9995']);
  });

  it('reads the same mass whichever way round the words are written', () => {
    // (sources: fullerene, as the file's head cites it; each pair is the same report with and without the comma, and must be read the same way)
    const both = (text: string): unknown[][] => [hrms(text), hrms(text.replace(/,(?=\d{3}\.)/g, ''))];
    expect(both('HRMS (MALDI-TOF) found 1,439.9991 calcd for [C60]₂+.')).toEqual([['1439.9991', ''], ['1439.9991', '']]);
    expect(both('HRMS (MALDI-TOF) calcd 1,439.9995 found 1,439.9991.')).toEqual([['1439.9991', '1439.9995'], ['1439.9991', '1439.9995']]);
    expect(both('HRMS (MALDI-TOF) found/calcd 1,439.9991/1,439.9995.')).toEqual([[null, ''], [null, '']]);
    // ("requires" in place of "calcd", which is rewritten before the reading)
    const requires = (text: string): unknown[] => { const c = readData(text); return [c.values.hrms?.found ?? null, c.hrms_calcd]; };
    expect(requires('HRMS (MALDI-TOF): [C60]₂+ requires 1,439.9995, found 1,439.9991.')).toEqual(['1439.9991', '1439.9995']);
    expect(requires('HRMS (MALDI-TOF): [C60]₂+ requires 1439.9995, found 1439.9991.')).toEqual(['1439.9991', '1439.9995']);
  });

  it('leaves a mass with no comma, and a difference in ppm, as they were', () => {
    // (sources: fullerene and caffeine, as the file's head cites them)
    expect(hrms('HRMS (ESI) m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.')).toEqual(['195.0874', '195.0877']);
    expect(hrms('HRMS (MALDI-TOF) m/z calcd for [C60]₂+ 1439.9995; found 1439.9991 (0.3 ppm).')).toEqual(['1439.9991', '1439.9995']);
  });

  it('reads a report written with no "HRMS" in front of it', () => {
    // (sources: caffeine, as the file's head cites it)
    expect(readData('m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.').values.hrms).toMatchObject({ found: '195.0874' });
    expect(I.isData('m/z calculated for [C8H11N4O2]+: 195.0877, observed: 195.0874.')).toBe(true);
    expect(I.isData('m/z: calcd 195.0877, found 195.0874.')).toBe(true);
    // (the journals' own spellings: a capital "Calcd" after the adduct, and "calcd." with its point)
    expect(readData('m/z: [M+H]+ Calcd for C8H11N4O2 195.0877; Found 195.0874.').values.hrms).toMatchObject({ found: '195.0874' });
    expect(readData('m/z calcd. for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.').values.hrms).toMatchObject({ found: '195.0874' });
  });

  it('starts nothing at an m/z that is not a report of its own', () => {
    // (the head before it already started the item, so the m/z goes on reading as part of it)
    // (sources: caffeine, and hexafluorobenzene C6F6 at 185.9904 as tests/c-si-1675.test.ts has it)
    expect(readData('HRMS (ESI): m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.').values.hrms).toMatchObject({ ionization: 'ESI', found: '195.0874' });
    expect(readData('HREIMS neg. m/z calcd for C6F6 185.9904, found 185.9901.').values.hrms).toMatchObject({ ionization: 'EI, negative' });
    // (a word that ends in "ms" is no mass spectrum: "prisms" and "atoms" leave the report after them to be read)
    expect(readData('White prisms (45 mg, 90%). m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.').values.hrms).toMatchObject({ found: '195.0874' });
    expect(readData('13C NMR (101 MHz, CDCl3) \u03b4 155.3, 151.6 (11 carbon atoms). m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.0874.').values.hrms).toMatchObject({ found: '195.0874' });
    // (a low-resolution list, plain text, and a sentence about the run with no mass in it, start nothing)
    expect(I.isData('GC-MS m/z 195 (M+), 180, 165.')).toBe(false);
    expect(I.isData('Peaks at the m/z calculated for the product were monitored.')).toBe(false);
    expect(I.isData('The product ion at m/z calcd for C8H11N4O2 [M+H]+ 195.0877 was extracted with a 5 ppm window.')).toBe(false);
    // (a low-resolution measurement beside a retention time is no high-resolution mass: the found value has one decimal)
    expect(I.isData('tR = 1.23 min; m/z calcd for C8H11N4O2 [M+H]+ 195.0877, found 195.1.')).toBe(false);
    expect(I.isData('The flow was set so that the m/z range was scanned every second.')).toBe(false);
  });
});
