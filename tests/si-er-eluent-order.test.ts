// An er whose eluent's ratio stands before it, "er (90:10, hexanes/iPrOH) = 97:3", and one that says which way round it is,
// "E.R. (S/R = 3:97)". (no source needed: every text is made here, and the values expected are the numbers written in it)

import { describe, expect, it } from 'vitest';
import { outsideRatios } from '../src/si/dr';
import { eeValue } from '../src/si/ms-check';
import { parseValues, rowFields } from '../src/si/ms-parse';
import { newCompound, parseData } from '../src/si/si-import';

const read = (line: string) => {
  const c = newCompound('1a', 'Example');
  parseData(line, c);
  return { ee: c.values.ee?.value, method: c.values.ee?.method, dr: c.values.dr?.value, left: c.unrecognised };
};
const PLACES = ['White solid (45 mg, 90%). @.', 'White solid (45 mg, 90%, @).', 'Yield: 45 mg (90%), @.', '@.'];

const ELUENT_FIRST = [
  'er (90:10, hexanes/iPrOH) = 97:3', 'er (90:10 hexanes/iPrOH) = 97:3', 'er (hexanes/iPrOH 90:10) = 97:3', 'er (hexanes/iPrOH = 90:10): 97:3',
  'er (90:10, hexanes/iPrOH) 97:3', 'er (90/10, hexanes/iPrOH) = 97/3', 'er (90:10, hexanes/iPrOH) 97 to 3', 'E.R. (90:10, hexanes/iPrOH) = 97:3',
  'e.r. (90:10, hexanes/iPrOH) of 97:3', 'enantiomeric ratio (90:10, hexanes/iPrOH) = 97:3', 'er (90:10, hexanes/iPrOH) was determined to be 97:3',
  'er(90:10,hexanes/iPrOH)97:3', 'er (90:10 hexanes/iPrOH, Chiralpak AD-H, 1.0 mL/min, 254 nm) = 97:3',
];

describe('An er after the brackets of its eluent', () => {
  it('is imported, not the ratio of the eluent', () => {
    for (const t of ELUENT_FIRST) for (const p of PLACES) expect([t, p, read(p.replace('@', t)).ee]).toEqual([t, p, '97:3 er']);
    expect(read('er (90:10, hexanes/iPrOH) = 97,5:2,5.').ee).toBe('97.5:2.5 er');
    expect(read('er (90:10, hexanes/iPrOH) >99:1.').ee).toBe('>99:1 er');
    expect(read('dr (90:10, hexanes/EtOAc) = 5:1.').dr).toBe('5:1');
    expect(read('10:1 dr, er (90:10, hexanes/iPrOH) = 97:3.')).toMatchObject({ ee: '97:3 er', dr: '10:1' });
  });
  it('is the er of the manuscript check, in text and in cells', () => {
    for (const t of ELUENT_FIRST) {
      expect([t, parseValues(t).er]).toEqual([t, '97:3']);
      expect([t, eeValue(t)]).toEqual([t, ['', 94, true]]);
      expect([t, rowFields({ er: t })]).toEqual([t, { er: '97:3' }]);
    }
    for (const t of ELUENT_FIRST.filter((x) => !x.startsWith('enantio'))) expect([t, rowFields({ 'ee / er': t })]).toEqual([t, { er: '97:3' }]);
    expect(rowFields({ dr: 'dr (90:10, hexanes/EtOAc) = 5:1' })).toEqual({ dr: '5:1' });
    expect(rowFields({ 'ee / er': 'dr (90:10, hexanes/EtOAc) = 5:1' })).toEqual({});
  });
  it('leaves an er in the brackets where the ratio after them is another one', () => {
    for (const t of ['er (97:3, hexanes/iPrOH)', 'er (97:3, HPLC), 10:1 dr', 'er (97:3, hexanes/iPrOH) 10:1 dr', 'er (97:3, hexanes/iPrOH) 90:10 iPrOH', '97:3 er (90:10, hexanes/iPrOH)', '97:3 er (90:10, hexanes/iPrOH) 5:1', 'er = 97:3 (hexanes/iPrOH 90:10)']) {
      expect([t, read(`White solid (45 mg, 90%). ${t}.`).ee]).toEqual([t, '97:3 er']);
      expect([t, parseValues(t).er]).toEqual([t, '97:3']);
    }
  });
  it('leaves the ratio in the brackets where they name no eluent', () => {
    expect(parseValues('The dr (>20:1) was 5:1 before chromatography').dr).toBe('>20:1');
    expect(parseValues('er (97:3) was 5:1 before recrystallization').er).toBe('97:3');
    expect(eeValue('er (97:3) was 5:1 before recrystallization')).toEqual(['', 94, true]);
    expect(read('er (97:3) was 5:1 before recrystallization.').ee).toBe('97:3 er');
    expect(rowFields({ dr: 'dr (10:1) = 5:1' })).toEqual({ dr: '10:1' });
  });
  it('leaves it too where what follows says that the ratio after them is of something else', () => {
    for (const t of ['= 1:1 mixture of rotamers', '1:1 mixture of rotamers', '= 1:1 mixture of diastereomers', '2:1 THF/H2O', '= 2:1 THF/H2O', '= 10:1 dr', '= 3:1 E/Z', 'was 80:20 before recrystallization', '= 80:20 (crude)', '= 80:20 prior to recrystallization']) {
      for (const b of ['(97:3, EtOH)', '(97:3, water)']) {
        expect([t, b, read(`er ${b} ${t}.`).ee]).toEqual([t, b, '97:3 er']);
        expect([t, b, parseValues(`er ${b} ${t}`).er]).toEqual([t, b, '97:3']);
      }
    }
  });
  it('is read after an eluent or a column whatever harmless words follow it', () => {
    for (const t of ['(90:10, toluene/acetone) = 97:3', '(90:10, Chiralpak AD-H) = 97:3', '(90:10, 1.0 mL/min) = 97:3', '(90:10, hexanes/iPrOH) = 97:3 (hexanes)', '(90:10, hexanes/iPrOH) = 97:3 together with the ketone', '(90:10, hexanes/iPrOH) = 97:3 after recrystallization', '(90:10, hexanes/iPrOH) = 97:3 (crude: 80:20)', '(90:10, hexanes/iPrOH) = 97:3 before and after recrystallization'])
      expect([t, read(`er ${t}.`).ee, parseValues(`er ${t}`).er]).toEqual([t, '97:3 er', '97:3']);
  });
  it('is read in a dr cell with a slash, with no label or spaces left', () => {
    for (const t of ['dr (90:10, hexanes/EtOAc) = 20/1', 'd.r. (90/10, hexanes/EtOAc) = 20/1', '(dr (90:10, hexanes/EtOAc) = 20/1)']) expect([t, rowFields({ dr: t })]).toEqual([t, { dr: '20:1' }]);
    expect(rowFields({ dr: 'dr (90:10, hexanes/EtOAc) = >20/1' })).toEqual({ dr: '>20:1' });
  });
  it('keeps the length of the text, and the time in step with it', () => {
    for (const t of [...ELUENT_FIRST, '', 'er', 'er ()']) expect([t, outsideRatios(t).length, outsideRatios(t, true).length]).toEqual([t, t.length, t.length]);
    const many = (n: number): string => 'er (90:10, hexanes/iPrOH) = 97:3; '.repeat(n);
    expect(outsideRatios(many(5000)).match(/er = 97:3 \(/g)).toHaveLength(5000);
  });
});

describe('Which way round an er is', () => {
  it('stays with the er imported', () => {
    for (const order of ['S/R', 'R/S', 'S:R', 'R:S']) {
      for (const t of [`E.R. (${order} = 3:97)`, `er (${order} 3:97)`, `er (${order}) 3:97`, `er (${order}) = 3:97`, `er = 3:97 (${order})`, `er (3:97, ${order})`, `3:97 er (${order})`, `er (${order} = 3 to 97)`, `er(${order}3:97)`, `enantiomeric ratio (${order} = 3:97)`, `er (90:10, hexanes/iPrOH) = 3:97 (${order})`])
        for (const p of PLACES) expect([t, p, read(p.replace('@', t)).ee]).toEqual([t, p, `3:97 er (${order.replace(':', '/')})`]);
    }
    expect(read('White solid (45 mg, 90%, S/R = 3:97 er).').ee).toBe('3:97 er (S/R)');
    expect(read('er (S/R = 3:97, HPLC).')).toEqual({ ee: '3:97 er (S/R)', method: 'HPLC', dr: undefined, left: [] });
    expect(read('3:97 er (HPLC, S/R).')).toEqual({ ee: '3:97 er (S/R)', method: 'HPLC', dr: undefined, left: [] });
  });
  it('is not made up where none is written, and an ee has none', () => {
    for (const t of ['97:3 er.', '97:3 er (S).', '97:3 er (HPLC).', '97:3 er, S/C = 100.']) expect([t, read(t).ee]).toEqual([t, '97:3 er']);
    expect(read('94% ee (S/R).').ee).toBe('94% ee');
  });
  it('is not made up from the name of a ligand', () => {
    for (const t of ['er 97:3 (R/S-BINAP used)', '97:3 er (R/S-BINAP)', '97:3 er (S/R-configured)', '97:3 er (R/S)-BINAP', '97:3 er (HPLC, R/S-BINAP)']) expect([t, read(`${t}.`).ee]).toEqual([t, '97:3 er']);
    expect(read('er 3:97 (S/R by HPLC).')).toMatchObject({ ee: '3:97 er (S/R)', method: 'HPLC' });
  });
  it('is the same with a slash and with a colon', () => {
    for (const [a, b] of [['S/R', 'S:R'], ['S:R', 'S/R']]) {
      const c = newCompound('1a', 'Example');
      parseData(`Colorless oil (32 mg, 81%, 3:97 er (${a})). HPLC (Chiralpak IA): er (${b} = 3:97).`, c);
      expect(c.values.ee).toEqual({ value: '3:97 er (S/R)', method: 'HPLC', column: 'Chiralpak IA' });
      expect(c.unrecognised).toEqual([]);
    }
  });
  it('is kept, and the HPLC line read, where only one of two places has it', () => {
    const hplc = 'HPLC (Chiralpak AD-H, 10% iPrOH/hexanes)';
    for (const [a, b] of [['er (S/R = 3:97)', '3:97 er'], ['3:97 er', 'er (S/R = 3:97)']]) {
      const c = newCompound('1a', 'Example');
      parseData(`White solid (45 mg, 90%, ${a}). ${hplc}, ${b}.`, c);
      expect(c.values.ee).toMatchObject({ value: '3:97 er (S/R)', column: 'Chiralpak AD-H' });
      expect(c.unrecognised.join(' ')).toContain('10% iPrOH/hexanes');
    }
    // (two that differ are both there for the person to see)
    expect(read(`White solid (45 mg, 90%, er (S/R = 3:97)). ${hplc}, er (R/S = 3:97).`).left.join(' ')).toContain('R/S = 3:97');
  });
  it('is read by the manuscript check as the same er', () => expect(eeValue('3:97 er (S/R)')).toEqual(eeValue('3:97 er')));
});

it('leaves the er where the ratio after its brackets is of isomers, not of enantiomers', () => {
  for (const next of ['20:1 E:Z', '= 4:1 l/b', '= 1:1 keto:enol', '= 3:2 regioisomers', '= 3:2 (major:minor)']) {
    expect([next, read(`er (97:3, hexanes/iPrOH) ${next}.`).ee]).toEqual([next, '97:3 er']);
    expect([next, parseValues(`er (97:3, hexanes/iPrOH) ${next}`).er]).toEqual([next, '97:3']);
  }
  expect(read('er (90:10, hexanes/iPrOH) = 97:3, 20:1 E:Z.').ee).toBe('97:3 er');
});
