// SI projects, NMR reports and calculation outputs: what was read wrong, lost or took minutes (textbook compounds; made-up values).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readQmOutput } from '../src/chem/qm-output';
import { parsePeakReport } from '../src/chem/nmr/check';
import { readPeaks } from '../src/si/nmr';
import { parseValues } from '../src/si/ms-parse';
import { BoxOwners } from '../src/ui/box-owners';

describe('a quantum chemistry output with very many jobs', () => {
  it('is read in step with its length', () => {
    const input = Array.from({ length: 4000 }, (_, i) => `|  ${i + 1}> ${i % 2 ? '$new_job' : '! PBE0 def2-SVP opt'}\n`).join('');
    const out = (n: number) => `                                 * O   R   C   A *\n${input}${Array.from({ length: n }, (_, i) => `JOB NUMBER ${(i % 2000) + 1}\n${i % 40 ? '' : `FINAL SINGLE POINT ENERGY      -1.${i}\n`}`).join('')}`;
    expect(readQmOutput(out(80), 'a.out')?.scf).toBe(-1.4);
    const start = performance.now();
    expect(readQmOutput(out(160_000), 'a.out')?.scf).toBe(-1.15996);
    expect(performance.now() - start).toBeLessThan(6000);
  }, 120_000);
});

describe('what a drawing in a box keeps (a pasted peak report)', () => {
  const ethanol = (id: number, dx = 0, off = 0) => ({ atoms: [[0, 0, 6], [12.4715, -7.2, 6], [24.943, 0, 8]].map(([x, y, z], i) => ({ id: id + i, x: x + dx + (i ? off : 0), y, z, label: null, charge: 0, isotope: 0 })), bonds: [{ id: id + 7, a1: id, a2: id + 1, order: 1, display: 'solid' }, { id: id + 8, a1: id + 1, a2: id + 2, order: 1, display: 'solid' }], captions: [], arrows: [], shapes: [] });
  it('is found again when its figure is read from the file: other ids, rounded places', () => {
    const owners = new BoxOwners(), tab = {}, own = owners.open(tab, 'Figure', ethanol(1));
    expect(owners.open(tab, 'Figure', ethanol(40, 0, 0.005))).toBe(own);
    // (moved while it was drawn in the box, too; but another figure with the same drawing has none of it)
    owners.keep(own, ethanol(1, 90));
    expect(owners.open(tab, 'Figure', ethanol(60, 90))).toBe(own);
    expect(owners.open(tab, 'Figure', ethanol(80, 200))).not.toBe(own);
    // (not one drawn another way, another molecule, or another tab's)
    expect(owners.open(tab, 'Figure', ethanol(1, 0, 3))).not.toBe(own);
    const other = ethanol(1); other.atoms[2].z = 7;
    expect(owners.open(tab, 'Figure', other)).not.toBe(own);
    expect(owners.open({}, 'Figure', ethanol(1))).not.toBe(own);
  });
  it('is one box\'s of an SI scheme, not that of another with the same label', () => {
    expect(readFileSync('src/ui/si-scheme.ts', 'utf8')).toContain('c ? undefined : `box ${str(b.id)} of ${k.id}`');
    const owners = new BoxOwners(), tab = {}, other = ethanol(1); other.atoms[2].z = 7;
    const open = owners.open.bind(owners) as (tab: object, title: string, contents: object, place: string) => object;
    const own = open(tab, 'SM (Scheme)', ethanol(1), 'box b1 of s1');
    expect(open(tab, 'SM (Scheme)', other, 'box b2 of s1')).not.toBe(own);
    expect(open(tab, 'SM (Scheme)', ethanol(1), 'box b1 of s2')).not.toBe(own);
    // (its own again however it was drawn since, and however its file gives it back)
    expect(open(tab, 'SM (Scheme)', ethanol(9, 0, 6), 'box b1 of s1')).toBe(own);
  });
});

describe('a mixture of D2O and water in a report', () => {
  it('is read before the bracket with the frequency, with no heading, with its ratio first, and in volumes past 100', () => {
    const peaks = ' δ 8.10 (d, J = 7.0 Hz, 1H), 3.61 (s, 2H)';
    const read = (head: string) => { const [l] = parsePeakReport(head + peaks).lists; return [l.solvent, !!l.water]; };
    for (const head of ['1H NMR in H2O/D2O 9:1 (600 MHz)', 'H2O/D2O 9:1,', '600 MHz, H2O/D2O 9:1,', '1H NMR (600 MHz, 9:1 in H2O/D2O)', '1H NMR (600 MHz, H2O/D2O 540:60)']) expect(read(head), head).toEqual(['D2O', true]);
    for (const head of ['1H NMR in H2O/D2O 1:9 (600 MHz)', '1H NMR (600 MHz, 1:9 in H2O/D2O)', '1H NMR (600 MHz, H2O/D2O 60:540)', '1H NMR (600 MHz, D2O)', '1H NMR in D2O (600 MHz)']) expect(read(head), head).toEqual(['D2O', false]);
    // (nor is a ratio of isomers before the waters theirs)
    for (const mix of ['rotamers 1:9', 'dr 1:4', '1:9 mixture of rotamers', 'E/Z = 1:9', 'dr > 1:20', 'dr ca. 1:4', 'rotamer ratio 1:9', 'rotamers (ratio 1:9)', 'cis:trans 1:9', 'keto/enol 1:9', 'anomers 1:9', '1:4 dr']) for (const [waters, wet] of [['H2O/D2O 9:1', true], ['H2O/D2O', true], ['H2O/D2O 1:9', false], ['D2O/H2O', false]] as const) expect(read(`1H NMR (600 MHz, ${mix} in ${waters})`), `${mix} in ${waters}`).toEqual(['D2O', wet]);
    // (two frequencies after the waters are no ratio of theirs; and with another solvent they are not the solvent)
    for (const head of ['1H NMR (H2O/D2O, 600/151 MHz)', '1H NMR (D2O/H2O 300/75 MHz)', '1H and 13C NMR (H2O/D2O 500/126 MHz)']) expect(read(head)[0], head).toBe('D2O');
    for (const head of ['1H NMR in CD3OD/D2O 9:1 (600 MHz)', '1H NMR in CD3CN/D2O 1:1 (600 MHz)', '1H NMR in D2O/CD3OD 1:4 (600 MHz)', '1H NMR in C6D6/D2O 9:1 (600 MHz)']) expect(read(head)[0], head).not.toBe('D2O');
  });
});

describe('a count before a group with its shift', () => {
  it('is no shift', () => {
    for (const list of ['13C NMR (101 MHz, CDCl3) δ 2×Boc 28.4, 80.1', '13C NMR δ 2 x Boc 28.4, 80.1', '13C NMR (101 MHz, CDCl3) δ 28.4, 2×OMe 80.1']) {
      expect(parsePeakReport(list).lists[0].peaks.map((p) => p.value), list).toEqual([28.4, 80.1]);
      expect(readPeaks(list).peaks.map((p) => p.shift), list).toEqual([28.4, 80.1]);
    }
  });
});

describe('a count before a carbon of the molecule', () => {
  it('is that of its shift', () => {
    for (const label of ['2×CH', '2×CH2', '2×Cq', '2 x CH3']) {
      const [a, b] = parsePeakReport(`13C NMR (101 MHz, CDCl3) δ ${label} 128.4, 120.2`).lists[0].peaks;
      expect([label, a.value, a.n, b.value]).toEqual([label, 128.4, 2, 120.2]);
    }
  });
});

describe('two NMR yields in one sentence', () => {
  it('are taken in the order of the text, each with its own isolated yield', () => {
    expect(parseValues('The reaction gave 2a in 95% NMR yield, along with the dimer in 10% yield by NMR (8% isolated).')).toEqual({ yield_nmr: '95', alternative_results: ['8% isolated'] });
    expect(parseValues('<5% NMR yield; 95% yield by NMR (85% isolated)')).toMatchObject({ yield_nmr: '95' });
    expect(parseValues('NMR yield <5%; 95% yield by NMR (85% isolated)')).toMatchObject({ yield_nmr: '95' });
    expect(parseValues('3a, 95% NMR yield (85% isolated)')).toEqual({ yield_nmr: '95', yield: '85' });
  });
});
