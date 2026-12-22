// @vitest-environment jsdom
//
// A polymer's repeat unit (its brackets and n) in the chemistry files that hold several structures. An SD or
// RXN file has a place for it, the structural repeat unit S-group (SRU: BIOVIA CTfile Formats 2020, M  STY, M  SMT,
// M  SDI; V3000 SGROUP SRU), as a MOL file does; CML and ChemDoodle JSON as written here have none, and say so.

import { describe, it, expect, vi } from 'vitest';
import { readScene, sceneToDoc, writeChemDoodleJson, writeCmlFile, writeRxnFile, writeSdfFile } from '../src/io/chem-formats';
import * as polymer from '../src/chem/polymer';
import { bracketsAround } from '../src/objects';
import { ACS_1996 } from '../src/style';
import { Doc, type Arrow } from '../src/model';

/** CH3-[CH2-CH2]label-CH3 drawn with its first atom at (x, 100), in square or round brackets. */
function chain(doc: Doc, x: number, label: string, bracket: 'square' | 'round' = 'square'): void {
  const a = [0, 1, 2, 3].map((i) => doc.addAtom(x + i * 12.47, i % 2 ? 92.8 : 100));
  for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
  const [l, r] = bracketsAround({ x1: x + 6, y1: 84, x2: x + 31, y2: 108 }, bracket);
  doc.addShape(l);
  doc.addShape({ ...r, repeat: label });
}
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 180, y: 100 }, head: { x: 240, y: 100 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 10, headWidth: 2.5 };
function drawing(...parts: ((d: Doc) => void)[]): Doc {
  const d = new Doc();
  d.style = { ...ACS_1996 };
  d.edit('d', () => parts.forEach((f) => f(d)));
  return d;
}
const open = (fmt: 'sdf' | 'rxn', text: string) => sceneToDoc(readScene(fmt, text)!, ACS_1996, null, { fromFile: true }).doc;
const units = (d: Doc) => polymer.repeatGroups(d).map((g) => [g.text, g.inner.length, g.crossing.length]).sort();
const LOST = /1 repeat unit written without its brackets and label \(this file keeps no brackets/;

describe('a polymer\'s repeat unit in files of several structures', () => {
  for (const v3000 of [false, true]) {
    const kind = v3000 ? 'V3000' : 'V2000';
    it(`is kept in each record of an SD file, ${kind}`, () => {
      const w = writeSdfFile(drawing((d) => chain(d, 100, 'n'), (d) => chain(d, 250, 'm', 'round')), { v3000 });
      expect(w.notes).toEqual([]);
      expect(w.text.match(v3000 ? /^M {2}V30 \d+ SRU /gm : /^M {2}STY .*SRU/gm)).toHaveLength(2);
      const d = open('sdf', w.text);
      expect(units(d)).toEqual([['m', 2, 2], ['n', 2, 2]]);
      expect([...d.shapes.values()].filter((s) => s.repeat).map((s) => [s.repeat, s.bracket]).sort()).toEqual([['m', 'round'], ['n', 'square']]);
    });

    it(`is kept in an RXN file, ${kind}`, () => {
      const w = writeRxnFile(drawing((d) => chain(d, 100, 'n'), (d) => d.addArrow(ARROW), (d) => chain(d, 260, 'n+1')), 'x', { v3000 });
      expect((w.notes ?? []).join(' ')).not.toMatch(/repeat/);
      expect(units(open('rxn', w.text))).toEqual([['n+1', 2, 2], ['n', 2, 2]]);
    });
  }

  for (const v3000 of [false, true]) {
    it(`moves its brackets with it beside a numbered group drawn out, ${v3000 ? 'V3000' : 'V2000'}`, () => {
      // (CH3-[CH2CH2]12-CH3 is drawn out to 26 carbons in the file, growing left, so the polymer left of it moves clear)
      const sdf = writeSdfFile(drawing((x) => chain(x, 100, 'n'), (x) => chain(x, 160, '12')), { v3000 });
      const rxn = writeRxnFile(drawing((x) => chain(x, 100, 'n'), (x) => x.addArrow(ARROW), (x) => chain(x, 260, '12')), 'x', { v3000 });
      for (const [fmt, w] of [['sdf', sdf], ['rxn', rxn]] as const) {
        const m = readScene(fmt, w.text)!.mols.find((q) => q.repeats?.some((g) => g.label === 'n'))!;
        const xs = m.atoms.map((a) => a.x), bx = m.repeats![0].brackets.map((b) => b[0]);
        // (each bracket crosses one of the chain's end bonds)
        expect(Math.min(...bx), fmt).toBeGreaterThan(Math.min(...xs)); expect(Math.max(...bx), fmt).toBeLessThan(Math.max(...xs));
        expect(units(open(fmt, w.text)), fmt).toEqual([['12', 2, 2], ['n', 2, 2]]);
      }
    });
  }

  it('keeps a numbered group inside it, and a group numbered 1, as a MOL file does', () => {
    // CH3-[CH2-[CH2]3-CH2]n-CH3
    const d = drawing((x) => {
      const a = [0, 1, 2, 3, 4].map((i) => x.addAtom(100 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 4; i++) x.addBond(a[i].id, a[i + 1].id, 1);
      for (const [x1, x2, y, label] of [[106, 143, 80, 'n'], [118.5, 131, 88, '3']] as const) {
        const [l, r] = bracketsAround({ x1, y1: y, x2, y2: 192 - y }, 'square');
        x.addShape(l); x.addShape({ ...r, repeat: label });
      }
    });
    expect(units(d)).toEqual([['3', 1, 2], ['n', 3, 2]]);
    for (const v3000 of [false, true]) {
      const w = writeSdfFile(d, { v3000 });
      expect(w.notes).toEqual([]);
      expect(units(open('sdf', w.text))).toEqual([['3', 1, 2], ['n', 3, 2]]);
    }
    expect(units(open('sdf', writeSdfFile(drawing((x) => chain(x, 100, '1'))).text))).toEqual([['1', 2, 2]]);
  });

  it('works the groups out once for a drawing of many', () => {
    const d = drawing((x) => { for (let i = 0; i < 40; i++) chain(x, 100 + i * 60, 'n'); });
    const all = vi.spyOn(polymer, 'repeatGroups');
    writeSdfFile(d);
    expect(all.mock.calls.length).toBeLessThan(5);
    all.mockRestore();
  });

  it('is said to be left out of a CML or ChemDoodle JSON file', () => {
    const d = drawing((x) => chain(x, 100, 'n'));
    for (const w of [writeCmlFile(d), writeChemDoodleJson(d)]) expect((w.notes ?? []).join(' ')).toMatch(LOST);
  });

  it('is not spoken of where a drawing has none', () => {
    const plain = drawing((d) => { const a = d.addAtom(100, 100), b = d.addAtom(112, 93); d.addBond(a.id, b.id, 1); });
    for (const w of [writeSdfFile(plain), writeCmlFile(plain), writeChemDoodleJson(plain)]) expect((w.notes ?? []).join(' ')).not.toMatch(/repeat/);
  });
});
