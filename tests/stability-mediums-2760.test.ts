// @vitest-environment jsdom
//
// Medium faults of the stability review (coordinators #2760): large or damaged drawings that froze the window, or that could not
// be drawn or opened. Every drawing and file is made here; the time limits are many times what each takes.
import { describe, expect, it } from 'vitest';
import { axialTags } from '../src/chem/axial';
import { cleanUpWays } from '../src/chem/cleanup';
import { countElectrons } from '../src/chem/electrons';
import { expandInPlace } from '../src/chem/expand';
import { addFileNicknames, labelGraph, labelSpec, layoutLabel } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { repeatGroups } from '../src/chem/polymer';
import { stackItems } from '../src/editor/stacking';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';

const seconds = (f: () => unknown): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };
const page = (inside: string): string => `<?xml version="1.0"?><CDXML><page id="1">${inside}</page></CDXML>`;

describe('a label of thousands of atoms', () => {
  it('on a metal with a charge leaves the drawing to be counted and saved', () => {
    const d = new Doc();
    d.edit('Draw', () => { d.addAtom(50, 50, 6, { label: 'Cu(SO3C3000H6001)2', charge: 1 }); });
    const [id] = d.atoms.keys();
    expect(() => countElectrons(d, id)).not.toThrow();
    expect(writeCdxml(d)).toContain('Cu(SO3C3000H6001)2');
    expect(toMolfile(d, [id]).molblock).toContain('END');
  });
  it('is laid out centered', () => {
    const spec = labelSpec(7, 'N' + 'NO'.repeat(100_000), 0, 0, 0, 0)!, box = layoutLabel({ ...spec, centred: true }, [], 10, (t) => t.length * 5).boxes;
    expect(box[0].x1 + box[box.length - 1].x2).toBeCloseTo(0, 5);
  }, 30_000);
});

describe('a file of thousands of abbreviations', () => {
  it('has them all known in a moment, a longer name still read before a shorter one', () => {
    const letters = (i: number) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26), 97 + Math.floor(i / 676));
    expect(seconds(() => { for (let i = 0; i < 5000; i++) addFileNicknames({ [`Zq${letters(i)}`]: '*CC(C)C' }); })).toBeLessThan(2);
    addFileNicknames({ Zqaaab: '*CCCCC' });
    // (one carbon more than Zqaaa, not Zqaaa with a b left over)
    const atoms = (label: string) => labelGraph(label, 1)?.atoms.length ?? 0;
    expect(atoms('OZqaaa')).toBeGreaterThan(4);
    expect(atoms('OZqaaab') - atoms('OZqaaa')).toBe(1);
  }, 60_000);
});

describe('Expand Label on a metal', () => {
  it('with two groups of 300 atoms takes a moment', () => {
    const d = new Doc(), pad = (v: number | string, w: number) => String(v).padStart(w);
    let at = 0;
    d.edit('Draw', () => { at = d.addAtom(0, 0, 15, { label: 'PQ' }).id; d.addBond(d.addAtom(-14, 0, 6).id, at); d.addBond(d.addAtom(0, 14, 6).id, at); });
    const atoms = ['    0.0000    0.0000    0.0000 P   0  0'], bonds: string[] = [];
    for (const t of [0, 2.1]) {
      let was = 1;
      for (let i = 0; i < 300; i++) {
        const r = 1.3 * (i + 1), o = (i % 2) * 0.75;
        atoms.push(`${pad((r * Math.cos(t) - o * Math.sin(t)).toFixed(4), 10)}${pad((r * Math.sin(t) + o * Math.cos(t)).toFixed(4), 10)}    0.0000 C   0  0`);
        bonds.push(`${pad(was, 3)}${pad(atoms.length, 3)}  1  0`);
        was = atoms.length;
      }
    }
    const mol = ['', '  x', '', `${pad(atoms.length, 3)}${pad(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`, ...atoms, ...bonds, 'M  END'].join('\n');
    expect(seconds(() => d.edit('Expand Label', () => { expandInPlace(d, at, mol); }))).toBeLessThan(3);
    expect(d.atoms.size).toBe(603);
  }, 60_000);
});

describe('very large structures', () => {
  const chain = (n: number): Doc => { const d = new Doc(); d.bulk(() => { let was = 0; for (let i = 0; i < n; i++) { const a = d.addAtom((i % 2000) * 12, Math.floor(i / 2000) * 40 + (i % 2) * 7, 6).id; if (was) d.addBond(was, a); was = a; } }); return d; };
  it('of one hundred and fifty thousand atoms has its place in the stacking order', () => {
    const d = chain(150_000);
    expect(stackItems(d).length).toBe(1);
  }, 60_000);
  it('has its axes looked for in a moment', () => {
    const n = 8000, pad = (v: number | string, w: number) => String(v).padStart(w);
    const mol = ['', '  x', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${n} ${n - 1} 0 0 0`, 'M  V30 BEGIN ATOM', ...Array.from({ length: n }, (_, i) => `M  V30 ${i + 1} C ${i} ${i % 2} 0 0`), 'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...Array.from({ length: n - 1 }, (_, i) => `M  V30 ${i + 1} 1 ${i + 1} ${i + 2}${i === 5 ? ' CFG=1' : ''}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', pad('', 1)].join('\n');
    expect(seconds(() => axialTags(mol))).toBeLessThan(1);
  });
  it('with a ring of 600 atoms drawn tangled is cleaned up in a moment', () => {
    const d = new Doc(), n = 600, wide = 14.4 * Math.sqrt(n);
    let s = 7;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    d.bulk(() => { const ids = Array.from({ length: n }, () => d.addAtom(wide * next(), wide * next(), 6).id); ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % n])); });
    let ways = 0;
    expect(seconds(() => { ways = cleanUpWays(d, new Set(d.atoms.keys())).length; })).toBeLessThan(2);
    expect(ways).toBeGreaterThan(0);
  }, 60_000);
});

describe('repeat groups', () => {
  it('of 4,000 structures are found in a moment', () => {
    const d = new Doc();
    d.bulk(() => { for (let i = 0; i < 4000; i++) { const x = (i % 40) * 80, y = Math.floor(i / 40) * 50, a = d.addAtom(x, y, 6), b = d.addAtom(x + 14, y, 6), c = d.addAtom(x + 28, y, 6); d.addBond(a.id, b.id); d.addBond(b.id, c.id);
      d.addShape({ kind: 'bracket', x1: x + 7, y1: y + 10, x2: x + 7, y2: y - 10 }); d.addShape({ kind: 'bracket', x1: x + 21, y1: y - 10, x2: x + 21, y2: y + 10, repeat: 'n' }); } });
    let found: ReturnType<typeof repeatGroups> = [];
    expect(seconds(() => { found = repeatGroups(d); })).toBeLessThan(6);
    expect([found.length, found.every((g) => g.inner.length === 1)]).toEqual([4000, true]);
  }, 60_000);
});

describe('a ChemDraw-format file', () => {
  it('cut off inside a comment, or with one never closed after the drawing, is opened as far as it goes', () => {
    const whole = page('<fragment id="2"><n id="3" p="0 0"/><n id="4" p="14 0"/><b id="5" B="3" E="4"/></fragment>');
    expect(readCdxml(whole + '\n<!-- junk').doc.atoms.size).toBe(2);
    const cut = whole.replace('</page></CDXML>', '<!-- cut');
    expect(() => readCdxml(cut)).toThrow(/damaged/i);
    const { doc, stats } = readCdxml(cut, { damaged: 'open' });
    expect([doc.atoms.size, stats.damaged]).toEqual([2, true]);
    // (a declared entity is still refused)
    expect(() => readCdxml(whole.replace('<CDXML>', '<!DOCTYPE CDXML [<!ENTITY a "b"><CDXML>'))).toThrow(/entities/);
  });
  it('of an object with tens of thousands of kinds of data not known here is opened in a moment', () => {
    const cdx = cdxmlToCdx(page('<fragment id="2"><n id="3" p="0 0"/></fragment>'));
    // (each a property of its own, no data: put in at the start of the first object, after the header of 22 bytes, its tag and its id)
    const many: number[] = [];
    for (let i = 0; i < 24_000; i++) many.push(i & 0xff, 0x20 + (i >> 8), 2, 0, 1, 2);
    const file = new Uint8Array([...cdx.slice(0, 28), ...many, ...cdx.slice(28)]);
    let xml = '';
    expect(seconds(() => { xml = cdxToCdxml(file); })).toBeLessThan(1.5);
    expect([xml.includes('<n id="3"'), xml.match(/="0102"/g)?.length]).toEqual([true, 24_000]);
  });
});
