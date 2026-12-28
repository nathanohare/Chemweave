import { describe, expect, it } from 'vitest';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';

// Labels and ratios in typed NMR lists, read alike by Check NMR Data and the SI Project.
// no source needed: made-up lists, whose shifts are the ones typed

const H = '1H NMR (400 MHz, CDCl3) δ ', C = '13C NMR (101 MHz, CDCl3) δ ';
const check = (text: string): number[] => parsePeakReport(text).lists.flatMap((l) => l.peaks.map((p) => p.value));
const project = (text: string): number[] => readPeaks(text).peaks.map((p) => p.shift);
const notes = (text: string): string[] => [parsePeakReport(text).lists.map((l) => l.longNote ?? '').join(' '), readPeaks(text).note ?? ''];

describe('a ratio of isomers', () => {
  it.each(['60/40 rotamers', 'rotamers 60/40', 'rotamers, 60:40', 'rotamers in 60/40 ratio', 'rotamers in a 60/40 ratio', 'rotamers = 60/40', 'rotamers 60 to 40', 'major/minor rotamer 60/40', 'mixture of rotamers, 60/40', '2 rotamers (60/40)', 'rotamers (1.5/1)', '1.5/1 mixture of rotamers', 'diastereomers 75/25', 'rotameric mixture 60/40',
    'rotamers 3:2', 'rotamers ca. 3:2', 'rotamers 7:3', 'rotamers 66/33', 'rotamers 2:1:1', 'rotamers 60:40:5', 'observed in 60/40 ratio', 'rotamers in approx. 60/40 ratio', 'isomers 60: 40', 'rotamers - 60/40', 'diastereoisomers 60/40', 'regioisomers 60/40', 'stereoisomers 60/40', 'atropisomers 60/40', 'tautomers 60/40', 'rotamers: 60/40', 'major/minor rotamer 3:1', 'major/minor rotamer: 3:1', 'rotamers 100/0', '100:0 mixture of rotamers'])('"%s" is no shift', (words) => {
    for (const read of [check, project]) {
      expect(read(`${C}170.5, 21.0, ${words}.`)).toEqual([170.5, 21]);
      expect(read(`${C}170.5, 21.0, ${words}, 14.0.`)).toEqual([170.5, 21, 14]);
    }
  });
  it('is none before a sentence that follows, with no comma', () => {
    for (const read of [check, project]) expect(read(`${C}170.5, 21.0 rotamers (60.0/40.0). HRMS calcd.`)).toEqual([170.5, 21]);
  });
  it('is not two rotamers\' shifts', () => {
    for (const read of [check, project]) for (const words of ['rotamers 80.1/79.5', 'rotamers (80.1/79.5)']) expect(read(`${C}170.5, ${words}, 21.0.`)).toEqual([170.5, 80.1, 79.5, 21]);
    for (const read of [check, project]) expect(read(`${C}170.5, rotamers 50.2/49.8, 21.0.`)).toEqual([170.5, 50.2, 49.8, 21]);
    for (const read of [check, project]) expect(read(`${H}7.30 (s, 1H), rotamers 1.00/0.95 (t, 3H).`)).toEqual(read(`${H}7.30 (s, 1H), rotamers 2.00/1.95 (t, 3H).`).map((x) => (x === 7.3 ? x : x - 1)));
  });
  it.each([['rotamers 1/0.95 (t, 3H)', [0.95]], ['rotamers 2:1: 7.26 (d, 1H)', [7.26]]] as const)('keeps the shifts beside it, %s', (words, shifts) => {
    for (const read of [check, project]) for (const x of shifts) expect(read(`${H}8.10 (s, 1H), ${words}, 3.80 (s, 3H).`)).toContain(x);
  });
  it('is not a range from 1.00', () => {
    for (const read of [check, project]) expect(read(`${H}8.10 (s, 1H), rotamers 1.00 to 1.25, 3.80 (s, 3H).`)).toEqual(read(`${H}8.10 (s, 1H), rotamers 2.00 to 2.25, 3.80 (s, 3H).`).map((x) => (x > 2 && x < 3 || x === 2 ? x - 1 : x)));
  });
  it.each(['isomer 1:7.26 (s, 1H)', 'major isomer 1 : 7.26 (s, 1H)', 'isomer 1: 7.26 (s, 1H)'])('is not an isomer\'s own number and its shift, %s', (item) => {
    for (const read of [check, project]) expect(read(`${H}8.10 (s, 1H), ${item}.`)).toContain(7.26);
  });
});

describe('an atom\'s label with its bracket', () => {
  it.each([[H, '8.10 (s, 1H)', 'H–2 (7.26, d, 7.30, d)', '3.80 (s, 3H)', [8.1, 3.8]], [C, '170.5', 'C-ipso-1 (128.4, x, 60.1)', '21.0', [170.5, 21]]] as const)('is no shift of its number, %s%s, %s', (head, first, item, last, shifts) => {
    for (const read of [check, project]) expect(read(`${head}${first}, ${item}, ${last}.`)).toEqual(shifts);
  });
  it.each(['C-ipso-1 (128.4)', 'C-ipso (128.4)', 'Cipso (128.4)', 'C-ortho (128.4)', 'C–2/C–6 (128.4)', 'C–2/6 (128.4)', 'C—2 (128.4)'])('%s has its shift', (item) => {
    for (const read of [check, project]) expect(read(`${C}170.5, ${item}, 21.0.`)).toEqual([170.5, 128.4, 21]);
  });
  it.each(['H–2/6 (7.26, d)', 'H–2/H–6 (7.26, d)', 'H—2 (7.26, d)'])('%s has its shift and no other', (item) => {
    for (const read of [check, project]) expect(read(`${H}8.10 (s, 1H), ${item}, 3.80 (s, 3H).`)).toEqual([8.1, 7.26, 3.8]);
  });
  it.each(['C-1 (128.4, d, 60.1, d)', 'Cq-4 (128.4, s, 60.1)', 'CH3-1 (28.4, q, 20.1, q)', 'C-1 (128.4, CH, 60.1)', 'C-1 (128.4; d, 60.1, d)', 'C-1 (128.4, and 60.1)'])('%s with two shifts is left out by both readers, which say so', (item) => {
    const text = `${C}170.5, ${item}, 21.0.`;
    for (const read of [check, project]) expect(read(text)).toEqual([170.5, 21]);
    for (const note of notes(text)) expect(note).toContain(`${item} was not read`);
  });
  it.each(['Ar-2 (7.26, d, 7.30, d)', 'Ha-2 (7.26, d, 7.30, d)', 'CH2-2 (3.26, d, 3.30, d)'])('%s left out is named in the note', (item) => {
    for (const note of notes(`${H}8.10 (s, 1H), ${item}, 3.80 (s, 3H).`)) expect(note).toContain(`${item} was not read`);
  });
  it.each([['C-3 (21.4, lit. 20.1)', 21.4], ['C-3 (21.4; lit. 20.1)', 21.4], ['C-3 (21.4, minor 20.1)', 21.4], ['C-3 (21.4 and minor 20.1)', 21.4], ['C-1 (128.4, HMBC to 7.26)', 128.4], ['C1 (128.4, d, J = 8.0 Hz)', 128.4], ['C1 (124.1, 2C)', 124.1]] as const)('%s has one shift, not its details\' numbers', (item, shift) => {
    for (const read of [check, project]) expect(read(`${C}170.5, ${item}, 14.0.`)).toEqual([170.5, shift, 14]);
  });
  it('has every shift of a plain list', () => {
    for (const read of [check, project]) for (const item of ['C-1 (128.4, 60.1)', 'C1 (128.4 and 60.1)', 'C1 (128.4; 60.1)', 'C-2/C-6 (128.4, 60.1)']) expect(read(`${C}170.5, ${item}, 21.0.`)).toEqual([170.5, 128.4, 60.1, 21]);
  });
});
