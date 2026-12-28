// What was read wrong from typed or pasted text: NMR lists, HRMS lines, diastereomer ratios, and the
// melting and boiling points of PubChem's sources (coordinators #2614).
import { describe, expect, it } from 'vitest';
import { readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parsePeakReport } from '../src/chem/nmr/check';
import { tempCell } from '../src/kb/compounds';
import { hrmsAdduct } from '../src/si/fields';
import { rowFields } from '../src/si/ms-parse';
import { peaks } from '../src/si/nmr';
import { parseCompound, parseData, parseHrms } from '../src/si/si-import';

// no source needed: every number here is the example text's own, read back, or its °C from K or °F.

/** The shifts Check NMR Data reads, list by list, and those the SI Project reads. */
const check = (text: string): number[][] => parsePeakReport(text).lists.map((l) => l.peaks.map((p) => p.value));
const si = (text: string): number[] => peaks(text).map((p) => p.shift);
/** Both readers give one list with these shifts. */
const reads = (text: string, shifts: number[]): void => {
  expect(check(text), text).toEqual([shifts]);
  expect(si(text), text).toEqual(shifts);
};
/** What Import SI fills in from a line of data. */
const imported = (line: string): Record<string, Record<string, unknown>> => {
  const c = parseCompound('1', 'Example', []);
  parseData(line, c);
  return c.values as Record<string, Record<string, unknown>>;
};

describe('NMR lists', () => {
  it('leaves out the literature shifts below zero after a comma', () => {
    reads('13C NMR δ 30.0, −5.0, lit. δ 30.1, −5.1', [30, -5]);
    reads('1H NMR δ 0.05 (s, 9H), −0.10 (s, 3H), lit. δ 0.06, −0.11', [0.05, -0.1]);
    expect(si('19F NMR δ −62.1, −110.2, lit. δ −62.3, −110.5')).toEqual([-62.1, -110.2]);
    // (a hyphen between two shifts is still a range's)
    expect(check('13C NMR δ 30.0-31.0 (m), 25.0, lit. δ 30.2, 25.1')).toEqual([[30.5, 25]]);
    // (one with a space before it only, too)
    expect(si('13C NMR δ 55.0, 31.0 -30.0 (m), lit. δ 30.6, 21.0')).toContain(21);
  });

  it('reads the first shift after a heading with the nucleus last and no colon', () => {
    reads('NMR 13C 170.5, 60.2', [170.5, 60.2]);
    reads('RMN de 13C 170.5, 60.2', [170.5, 60.2]);
    reads('NMR 1H 7.26 (s, 1H), 2.10 (s, 3H)', [7.26, 2.1]);
    reads('NMR 13C {1H} 170.5, 60.2', [170.5, 60.2]);
  });

  it('reads a carbon label with a dash before a shift marked (m) or (br)', () => {
    reads('13C NMR (101 MHz, CDCl3) δC1 – 130.0 (m), C2 – 125.0 (m)', [130, 125]);
    reads('13C NMR (101 MHz, CDCl3) δC1 – 130.0 (br)', [130]);
    reads('13C NMR (101 MHz, CDCl3) δC14 – 22.6 (m), C15 – 22.9 (m)', [22.6, 22.9]);
    // (a multiplet's range is still one)
    expect(check('13C NMR (101 MHz, CDCl3) δC20 – 30 (m), 14.1')).toEqual([[25, 14.1]]);
  });

  it('reads the second isomer whose first shift is over 260 ppm', () => {
    reads('13C NMR (101 MHz, CDCl3) δ 315.2 (C=Cr), 130.4, 21.5; minor isomer 312.6 (C=Cr), 129.8, 20.7', [315.2, 130.4, 21.5, 312.6, 129.8, 20.7]);
    reads('13C NMR (101 MHz, CDCl3) δ 315.2, 130.4, 21.5; (Z)-isomer: 312.6, 129.8', [315.2, 130.4, 21.5, 312.6, 129.8]);
    // (a mass spectrum's numbers still end the list)
    reads('13C NMR (101 MHz, CDCl3) δ 170.4, 130.4, 21.5; minor isomer LCMS 312.6, 129.8', [170.4, 130.4, 21.5]);
    reads('13C NMR (101 MHz, CDCl3) δ 170.4, 130.4, 21.5; minor isomer (LCMS): 312.6, 129.8', [170.4, 130.4, 21.5]);
    reads('13C NMR (101 MHz, CDCl3) δ 170.4, 130.4, 21.5; minor isomer 312.6 (M+), 129.8', [170.4, 130.4, 21.5]);
  });
});

describe('Import SI', () => {
  it('reads [M] with no charge in negative electrospray as [M]−, not [M−H]−', () => {
    const hrms = imported('HRMS (ESI-) m/z: [M] calcd for C6F6 185.9904, found 185.9900.').hrms;
    expect(hrmsAdduct(hrms)).toBe('[M]−');
    expect(hrms.formula).toBe('C6F6');
    // (the ion after the formula, before the number)
    expect(hrmsAdduct(imported('HRMS (ESI-) m/z: calcd for C6F6 [M] 185.9904, found 185.9900.').hrms)).toBe('[M]−');
    // (with no ion printed it stays the deprotonated one)
    expect(hrmsAdduct(imported('HRMS (ESI-) m/z: calcd for C6F6 185.9904, found 185.9900.').hrms)).toBe('[M−H]−');
  });

  it('keeps an iodine in brackets on a carbon in an ion formula', () => {
    expect(parseHrms('HRMS (ESI) m/z: calcd for [CH3CH(I)CH2NH3]+ 185.9774, found 185.9770')[2]).toBe('CH3CHICH2NH3+');
    expect(parseHrms('HRMS (ESI) m/z: calcd for CH3CH(I)CH2NH3+ 185.9774')[2]).toBe('CH3CHICH2NH3+');
    // (an oxidation state is still none, a nonmetal's too)
    expect(parseHrms('HRMS (ESI) m/z: calcd for [P(V)(C20H12N4)Cl2]+ 409.0171')[2]).toBe('PC20H12N4Cl2+');
    expect(parseHrms('HRMS (ESI) m/z: calcd for [Cu(I)(phen)2]+ 423.0665')[2]).toBe('CuC24H16N4+');
  });

  it('reads a dr with two decimal commas whose parts make a little less than 100', () => {
    expect(rowFields({ dr: '0,1:99,7' }).dr).toBe('0.1:99.7');
    expect(rowFields({ dr: '0,1:99,9' }).dr).toBe('0.1:99.9');
    // (an ee and an er with only a comma between them are still two values)
    expect(rowFields({ 'ee / er': '2,51:49,2' })).not.toMatchObject({ er: '2.51:49.2' });
    expect(rowFields({ er: '94,97:3' }).er).toBe('97:3');
    expect(rowFields({ er: '0,50:50' }).er).toBe('50:50');
  });

  it('keeps the whole method of a dr printed after an ee when it has a comma', () => {
    expect(imported('94% ee, 10:1 dr (NMR, crude sample).').dr).toEqual({ value: '10:1', method: 'NMR, crude sample' });
    // (the brackets that hold the dr itself, or another ratio, are read as before)
    expect(imported('94% ee (10:1 dr, determined by 1H NMR).').dr.value).toBe('10:1');
    expect(imported('94% ee, 10:1 dr (NMR, 4:1 before chromatography).').dr).toEqual({ value: '10:1', method: 'NMR' });
    expect(imported('94% ee (HPLC), 10:1 dr (NMR).').dr).toEqual({ value: '10:1', method: 'NMR' });
  });
});

describe('melting and boiling points', () => {
  const both = (text: string, c: number | null): void => {
    expect(readBoilingPoint([text])?.c ?? null, text).toBe(c);
    expect(tempCell(text, 'bp')?.value ?? null, text).toBe(c);
  };

  it('knows a compound decomposes where the text first says what it does not do', () => {
    both('Does not sublime but decomposes at 200 °C. Boils at 180 °C.', 180);
    expect(readMeltingPoint(['Does not sublime but decomposes at 200 °C'])).toEqual({ c: 200, how: 'decomposes' });
    expect(readMeltingPoint(['Without sublimation or appreciable decomposition at 200 °C'])).toEqual({ c: 200 });
  });

  it('reads where a compound distills after it is said not to decompose', () => {
    both('Does not decompose but distills at 120 °C', 120);
    both('Does not decompose at 200 °C', null);
    both('Does not decompose but darkens at 200 °C; bp 250 °C', 250);
    // (not where steam or an azeotrope does)
    both('Soluble in water. Distills at 120 °C', 120);
    for (const t of ['Steam distills at 99 °C', 'Steam distills at 99 °C (210 °F)', 'Steam-distills at 99 °C', 'Distills at 98 °C (with steam)', 'Distills at 98 °C (208 °F) with steam', 'The azeotrope with water distills at 85 °C (185 °F)']) both(t, null);
    both('Water azeotrope distills at 85 °C; bp 110 °C', 110);
  });

  it('estimates no boiling point at 1 atm where it is stable only under vacuum', () => {
    both('100 °C at 10 mm Hg; distills without decomposition only under vacuum.', null);
    both('100 °C at 10 mm Hg; distills without decomposition under vacuum only.', null);
  });

  it('takes no heating rate for a melting point', () => {
    for (const text of ['Heating rate 10 Kelvin/min; melts at 400 K', '10 K/min; mp 400 K', '10 K min-1; mp 400 K', '10 K per minute; mp 400 K']) {
      expect(readMeltingPoint([text])?.c, text).toBeCloseTo(126.85, 2);
      expect(tempCell(text)?.value, text).toBeCloseTo(126.85, 0);
    }
    // (a solvent after a slash is no hour)
    expect(readMeltingPoint(['mp 165 °C/H2O'])?.c).toBe(165);
  });

  it('takes no reading at another pressure for the °C of one in K or °F', () => {
    both('473.15 K at 760 mm Hg; 30 Celsius at 0.5 mm Hg', 200);
    both('392 °F at 760 mm Hg; 30 °C at 5 mm Hg', 200);
    expect(tempCell('473.15 K at 760 mm Hg, 30 °C at reduced pressure', 'bp')?.value).toBe(200);
    // (the same temperature in °C is still taken as the source gives it)
    expect(tempCell('392 °F (200 °C) at 760 mm Hg', 'bp')?.value).toBe(200);
  });
});
