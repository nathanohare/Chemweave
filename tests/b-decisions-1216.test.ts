// Three decisions by the maintainer (December 2026), one describe each:
//  1. an NMR solvent written without its deuteration is read as the fully deuterated solvent, with a
//     note for plain acetone and for methanol-d (one D) to check what was meant;
//  2. the crossed double bond style is named Double (Either);
//  3. a crossed double bond is saved as "either" whatever the size of its ring.
// (A fourth, Copy with nothing selected, was not changed: see the change file's pull request.)
// Structures are built here in code; no file made by another program is used.
// Chemistry sources:
// - Solvents: acetone-d6 is (CD3)2CO, methanol-d4 is CD3OD, and methanol-d is CH3OD, one deuterium
//   (Fulmer et al., "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and
//   Gases in Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29,
//   2176, doi:10.1021/om100106e, Table 1).
// - Molfile: bond stereo 3 is "cis or trans" (either) on a double bond (BIOVIA CTfile Formats 2020,
//   V2000 bond block); Marvin writes it as MDL conventionValue 3.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { nmrSolventOf } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { DOUBLE_STYLES } from '../src/editor/bond-styles';
import { keptMolfileDoc, writeChemDoodleJson, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile, writeSdfFile } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';
import { openProject } from './review-batch06-helpers';

const listOf = (header: string) => parsePeakLists(`1H NMR (${header}) δ 2.05 (s, 3H).`)[0];
const noteOf = (header: string) => listOf(header).solventNote;
const findingsOf = (header: string) => checkData(listOf(header), [], []).findings.map((f) => f.text);

describe('NMR solvent names without a deuteration are read as the fully deuterated solvent', () => {
  it('reads plain acetone as acetone-d6 and says the deuteration was assumed', () => {
    expect(listOf('400 MHz, acetone').solvent).toBe('acetone-d6');
    expect(noteOf('400 MHz, acetone')).toBe('The solvent is given as acetone, with no deuteration: acetone-d₆ was assumed. Check that this is what was meant.');
    expect(findingsOf('400 MHz, acetone')).toContain(noteOf('400 MHz, acetone'));
  });
  it('gives no note when the acetone is written deuterated', () => {
    for (const h of ['400 MHz, acetone-d6', '400 MHz, (CD3)2CO', '400 MHz, [D6]acetone', '400 MHz, d6-acetone']) {
      expect([h, listOf(h).solvent, noteOf(h)]).toEqual([h, 'acetone-d6', undefined]);
    }
  });
  it('reads plain chloroform, DMSO and benzene as CDCl3, DMSO-d6 and C6D6 with no note', () => {
    expect([listOf('400 MHz, chloroform').solvent, noteOf('400 MHz, chloroform')]).toEqual(['CDCl3', undefined]);
    expect([listOf('400 MHz, DMSO').solvent, noteOf('400 MHz, DMSO')]).toEqual(['DMSO-d6', undefined]);
    expect([listOf('400 MHz, benzene').solvent, noteOf('400 MHz, benzene')]).toEqual(['C6D6', undefined]);
  });
  it('reads methanol-d (one D, CH3OD) as CD3OD and asks whether methanol-d4 was meant', () => {
    expect(nmrSolventOf('methanol-d')).toBe('CD3OD');
    expect(listOf('400 MHz, methanol-d').solvent).toBe('CD3OD');
    expect(noteOf('400 MHz, methanol-d')).toBe('The solvent is given as methanol-d (one deuterium, CH₃OD), which is read as methanol-d₄ (CD₃OD). Check whether methanol-d₄ was meant.');
    expect(findingsOf('400 MHz, methanol-d')).toContain(noteOf('400 MHz, methanol-d'));
    // (methanol-d4 itself needs no question)
    expect([listOf('400 MHz, methanol-d4').solvent, noteOf('400 MHz, methanol-d4')]).toEqual(['CD3OD', undefined]);
  });
  it('says the same in the SI Project check: solvent read, and a note for plain acetone and methanol-d', async () => {
    expect(siNmr.solventOf('1H NMR (400 MHz, acetone) δ 2.05 (s, 3H).')).toBe('acetone-d6');
    expect(siNmr.solventOf('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H).')).toBe('CD3OD');
    expect(siNmr.solventOf('1H NMR (400 MHz, benzene) δ 7.16 (s, 1H).')).toBe('C6D6');
    // (acetone elsewhere in a report is an impurity, not the solvent)
    expect(siNmr.solventOf('1H NMR δ 2.17 (s, 3H, acetone).')).toBe('');
    const { p } = await openProject();
    const c = p.compounds[0];
    c.data.fields = [{ key: 'nmr' }];
    const run = (text: string) => { c.data.values = { nmr: [{ id: 'r1', nucleus: '1H', text }] }; return allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message); };
    expect(run('1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)').some((m) => m.includes('acetone-d₆ was assumed'))).toBe(true);
    expect(run('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H)').some((m) => m.includes('Check whether methanol-d₄ was meant'))).toBe(true);
    expect(run('1H NMR (400 MHz, acetone-d6) δ 2.05 (s, 3H)').some((m) => /assumed|was meant/.test(m))).toBe(false);
  });
});

describe('The crossed double bond style is named Double (Either)', () => {
  it('lists the style as Double (Either) and keeps its id', () => {
    const wavy = DOUBLE_STYLES.find(([id]) => id === 'wavy');
    expect(wavy?.[1]).toBe('Double (Either)');
    expect(DOUBLE_STYLES.some(([, name]) => /Crossed/.test(name))).toBe(false);
  });
  it('names it so in the Bond menu too, and nowhere as Crossed (E or Z)', () => {
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toContain("as(2, 'wavy', 'Double (Either)')");
    expect(main).not.toContain('Crossed (E or Z)');
  });
});

/** A ring of n carbons, its first bond a crossed (wavy) double bond. */
function ringWithCrossed(n: number): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  const L = d.style.bondLength;
  d.edit('r', () => {
    const r = Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n; return d.addAtom(Math.cos(t) * L * n / 6, Math.sin(t) * L * n / 6).id; });
    for (let i = 0; i < n; i++) d.addBond(r[i], r[(i + 1) % n], i === 0 ? 2 : 1, i === 0 ? 'wavy' : 'solid');
  });
  return d;
}
/** The stereo field of each double bond in a V2000 molblock, or V3000's CFG=2 as 3. */
const doubleStereo = (mb: string) => mb.split('\n').flatMap((l) => {
  if (/^\s*\d+\s+\d+\s+2\s+\d+/.test(l) && l.length < 40) return [+l.trim().split(/\s+/)[3]];
  if (/^M {2}V30 \d+ 2 \d+ \d+/.test(l)) return [/ CFG=2\b/.test(l) ? 3 : 0];
  return [];
});

describe('A crossed double bond is saved as either whatever the size of its ring', () => {
  it('writes a ring of five to eight atoms as either in a molfile, an SD file, KET and ChemDoodle JSON', () => {
    for (const n of [3, 5, 6, 7, 8]) {
      const d = ringWithCrossed(n);
      expect([n, doubleStereo(toMolfile(d, d.atoms.keys()).molblock), doubleStereo(writeMolFile(d).text), doubleStereo(writeSdfFile(d).text)]).toEqual([n, [3], [3], [3]]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect([n, (JSON.parse(writeKetFile(d).text).mol0.bonds as any[]).filter((b) => b.type === 2).map((b) => b.stereo)]).toEqual([n, [3]]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect([n, (JSON.parse(writeChemDoodleJson(d).text).m[0].b as any[]).filter((b) => b.o === 2).map((b) => b.s)]).toEqual([n, ['ambiguous']]);
    }
  });
  it('writes it as MDL conventionValue 3 in Marvin and CML, with the note only where it is true', () => {
    const d = ringWithCrossed(6);
    const mrv = writeMrvFile(d), cml = writeCmlFile(d);
    expect(mrv.text).toContain('conventionValue="3"');
    expect(cml.text).toContain('conventionValue="3"');
    // (Marvin keeps it, so no note; plain CML's own bondStereo can't say either, so its note stays)
    expect((mrv.notes ?? []).some((n) => /crossed/.test(n))).toBe(false);
    expect((cml.notes ?? []).some((n) => /crossed/.test(n))).toBe(true);
  });
  it('opens a ring double bond with stereo 3 crossed', () => {
    // cyclohexene with its C1=C2 bond marked either (bond stereo 3), a molfile written here by hand
    const atoms = [[0, 1.4], [1.2124, 0.7], [1.2124, -0.7], [0, -1.4], [-1.2124, -0.7], [-1.2124, 0.7]]
      .map(([x, y]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`);
    const bonds = [[1, 2, 2, 3], [2, 3, 1, 0], [3, 4, 1, 0], [4, 5, 1, 0], [5, 6, 1, 0], [6, 1, 1, 0]].map((b) => b.map((v) => String(v).padStart(3)).join(''));
    const mol = ['', '  Example 2D', '', '  6  6  0  0  0  0  0  0  0  0999 V2000', ...atoms, ...bonds, 'M  END', ''].join('\n');
    const doc = keptMolfileDoc(mol, ACS_1996)!;
    expect([...doc.bonds.values()].find((b) => b.order === 2)?.display).toBe('wavy');
  });
});

describe('Copy with nothing selected copies nothing', () => {
  it('greys Copy, Copy as CDXML Text and Copy as SVG with nothing selected, even with a drawing', async () => {
    const { whyNot, WHY } = await import('../src/editor/can-run');
    const nothing = { any: false, count: 0, atoms: 0, bonds: 0, captions: 0, arrows: 0, structure: false, curved: false, geo: false, pictures: 0, plainPictures: 0, brackets: false, orbitals: false, empty: false } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(whyNot(cmd, nothing), cmd).toBe(WHY.copy);
    expect(WHY.copy).toBe('Select something to copy.');
  });
  it('still copies a selection', async () => {
    const { whyNot } = await import('../src/editor/can-run');
    const one = { any: true, count: 1, atoms: 1, bonds: 0, captions: 0, arrows: 0, structure: true, curved: false, geo: false, pictures: 0, plainPictures: 0, brackets: false, orbitals: false, empty: false } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(whyNot(cmd, one), cmd).toBeNull();
  });
  it('the commands themselves stop before copying when nothing is selected', () => {
    // (main.ts cannot be imported in a test: its Copy commands are checked by their source)
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    for (const fn of ['function copy(): Promise<void> {', 'function copyCdxmlText(): Promise<void> | void {', 'async function copySvgOfSelection(): Promise<void> {']) {
      const at = src.indexOf(fn);
      expect(at, fn).toBeGreaterThan(-1);
      expect(src.slice(at, at + 200), fn).toContain('if (!editor.hasSelection()) { flash(WHY.copy); return');
    }
  });
});
