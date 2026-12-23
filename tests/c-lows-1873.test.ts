// @vitest-environment jsdom
// Anions kept under their names in the electron count, the lock's solvent in NMR headers, and repeat
// brackets on sloping chains (coordinators issue 1873). Every drawing and report is made here. Outside facts used:
// - A one-electron anion (acetate, mesylate, nitrate, cyanide, an alkyl, an amide) is X and a cyclopentadienyl L2X:
//   M. L. H. Green, J. Organomet. Chem. 1995, 500, 127. PdX2 is Pd(II), d8, with 12 electrons as drawn.
// - The lock's solvent is not the sample's; acetone-d6, CDCl3 and THF-d8: Organometallics 2010, 29, 2176.
// - 298 K is 25 °C.
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons, ligandKey } from '../src/chem/electrons';
import { bracketsAround } from '../src/objects';
import { expandNumbered, repeatGroups } from '../src/chem/polymer';
import { parsePeakLists } from '../src/chem/nmr/check';
import { headerSolvent, headerWritten, peaks, solventOf } from '../src/si/nmr';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

describe('an anion kept under its name on a metal cation', () => {
  /** M2+ with two of the ligand, each kept as `group`: its class, oxidation state, electrons and charge. */
  const count = (label: string, group: string, z = 46) => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, z, { charge: 2 }).id;
      for (const x of [-20, 20]) doc.addBond(doc.addAtom(x, 0, 8, { label, group }).id, m);
      return m;
    });
    const c = countElectrons(doc, id)[0];
    return [c.classification, c.oxidation, c.electrons, c.charge];
  };
  it('gives an X, whatever name it is under', () => {
    for (const label of ['OAc', 'O2CMe', 'OCOCH3', 'OCOMe', 'O2CCH3', 'MeCO2', 'CH3CO2']) expect(count(label, '[O-]C(C)=O'), label).toEqual(['MX₂', 2, 12, 0]);
    for (const [label, group] of [['OMs', '[O-]S(C)(=O)=O'], ['NO3', '[O-][N+](=O)[O-]'], ['CN', '[C-]#N'], ['Ph', '[c-]1ccccc1'], ['NMe2', '[N-](C)C'], ['SPh', '[S-]c1ccccc1']]) expect(count(label, group), label).toEqual(['MX₂', 2, 12, 0]);
  });
  it('is L2X for a cyclopentadienide: ferrocene is Fe(II) with 18 electrons', () => {
    expect(count('Cp', '[CH-]1C=CC=C1', 26)).toEqual(['ML₄X₂', 2, 18, 0]);
  });
  it('still gives a pair where the group kept is the acid', () => {
    expect(count('OMs', 'OS(C)(=O)=O').slice(0, 2)).not.toEqual(['MX₂', 2]);
  });
  // no source needed: a drawing's own setting is kept
  it('keeps a type set by hand beside a bridging acetate once that one is deleted', () => {
    const doc = new Doc();
    const oac = (x: number, y: number) => doc.addAtom(x, y, 8, { label: 'OAc', group: '[O-]C(C)=O' }).id;
    const [pd, bridging] = doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, 46, { charge: 2, ecount: { types: { 'OAc|X': 'LX' } } }).id, n = doc.addAtom(40, 0, 46, { charge: 2 }).id, mu = oac(20, 0);
      for (const [o, to] of [[oac(-20, 0), m], [mu, m], [mu, n]]) doc.addBond(o, to);
      return [m, mu];
    });
    doc.edit('Delete', () => { doc.removeAtom(bridging); });
    const c = countElectrons(doc, pd)[0];
    expect(c.ligands.map((r) => [r.type, ligandKey(r)])).toEqual([['LX', 'OAc|X']]);
  });
  // no source needed: as above
  it('uses a type set by hand for a name this program does not know', () => {
    const doc = new Doc();
    const pd = doc.edit('Draw', () => { const m = doc.addAtom(0, 0, 46, { charge: 2, ecount: { types: { 'C^N|L': 'LX' } } }).id; for (const x of [-20, 20]) doc.addBond(doc.addAtom(x, 0, 6, { label: 'C^N', group: '[c-]1ccccc1-c1ccccn1' }).id, m); return m; });
    expect(countElectrons(doc, pd)[0].ligands.map((r) => r.type)).toEqual(['LX']);
  });
});

describe('a lock\'s solvent in an NMR header', () => {
  const read = (h: string) => { const t = `1H NMR (400 MHz, ${h}) δ 2.05 (s, 3H)`; return [headerSolvent(t)?.name ?? '', solventOf(t), parsePeakLists(t)[0].solvent ?? '']; };
  const sameAt = (h: string, name: string) => { const t = `${h} δ 2.05 (s, 3H)`; expect([headerSolvent(t)?.name ?? '', solventOf(t), parsePeakLists(t)[0].solvent ?? ''], h).toEqual([name, name, name]); };
  const same = (h: string, name: string) => expect(read(h), h).toEqual([name, name, name]);
  it('is not the sample\'s, in a part of its own or in brackets with more after them', () => {
    for (const h of ['acetone, CDCl3 lock', 'CDCl3 lock, acetone', 'acetone (CDCl3-lock)', 'acetone (CDCl3 lock) (25 °C)', 'acetone (CDCl3 lock) at 25 C (298 K)', 'acetone (CDCl3 locked)']) same(h, 'acetone-d6');
    same('THF, C6D6 lock', 'THF-d8');
    expect(headerWritten('2H NMR (61 MHz, CDCl3 lock, acetone) δ 2.05')).toBe('acetone');
  });
  it('is not given to a sample in a solvent with no deuterium', () => {
    same('CH2Cl2 (C6D6 lock)', '');
    same('neat, C6D6 lock', '');
  });
  it('leaves a second solvent of the sample written after it', () => {
    same('acetone (CDCl3 lock) / CD3OD', 'CD3OD');
    expect(headerSolvent('1H NMR (400 MHz, acetone (CDCl3 lock) / CD3OD) δ 2.05 (s, 3H)')!.written).toBe('acetone / CD3OD');
  });
  it('is left out in a header with no frequency too, and in other words for it', () => {
    for (const h of ['1H NMR (acetone, CDCl3 lock)', '1H NMR, 400 MHz, acetone, CDCl3 lock:', '1H NMR (acetone (CDCl3 lock) + D2O)', '1H NMR (400 MHz) acetone (CDCl3 lock) + D2O']) sameAt(h, 'acetone-d6');
    for (const h of ['acetone (CDCl3 ext. lock)', 'acetone, CDCl3 ext. lock', 'acetone, CDCl3 (lock)']) same(h, 'acetone-d6');
    for (const h of ['1H NMR (CH2Cl2 (C6D6 lock))', '1H NMR (CH2Cl2, C6D6 lock)']) sameAt(h, '');
    for (const h of ['CH2Cl2, C6D6 for lock', 'CH2Cl2 (C6D6, lock)', 'CH2Cl2, C6D6 insert lock', 'CH2Cl2 (C6D6 coaxial lock)', 'C6H6 (C6D6 lock)', 'PhF, C6D6 lock', '(CH3)2SO, D2O lock', '0.1 M in CH2Cl2, C6D6 lock']) same(h, '');
  });
  it('is the sample\'s beside an additive, a standard or a reference', () => {
    for (const h of ['D2O lock, water suppression', 'D2O lock, dioxane internal standard', 'D2O lock, TFA added', 'TFA salt, D2O lock', 'D2O lock, acetone as internal reference']) same(h, 'D2O');
    for (const h of ['CDCl3 lock, CFCl3', 'CDCl3 lock, TFA as external standard', 'CDCl3 lock, TMS in CHCl3 capillary', 'CDCl3 lock, external CFCl3 in toluene']) same(h, 'CDCl3');
    same('C6D6 lock, 298 K, 2 equiv THF', 'C6D6');
    // (and in the sentence before the report, where nothing else is named)
    expect(solventOf('Spectra were recorded with a CDCl3 lock. 1H NMR (400 MHz) δ 7.26 (s, 1H)')).toBe('CDCl3');
  });
  it('is the sample\'s where nothing else is named', () => {
    for (const h of ['CDCl3 lock', 'sample (CDCl3 lock)', 'CDCl3 as external lock, CDCl3']) same(h, 'CDCl3');
  });
});

describe('a temperature in both units straight before the first shift', () => {
  it('is no shift, with no colon after it', () => {
    for (const t of ['13C NMR (101 MHz, CDCl3) δ 298 [25 °C] 171.4, 60.5', '13C NMR (101 MHz, CDCl3) δ 298 (25 °C) 171.4, 60.5']) {
      expect(peaks(t).map((p) => p.shift), t).toEqual([171.4, 60.5]);
      expect(parsePeakLists(t)[0].peaks.map((p) => p.value), t).toEqual([171.4, 60.5]);
    }
    // (a shift with the temperature it was measured at stays one)
    expect(peaks('31P NMR (162 MHz, toluene-d8) δ 253 (-20 °C) 148 (25 °C)').map((p) => p.shift)).toEqual([253, 148]);
    expect(peaks('13C NMR (101 MHz, CDCl3) δ 25 (298 K), 14.1').map((p) => p.shift)).toEqual([25, 14.1]);
  });
});

describe('nested repeat brackets', () => {
  /** Twelve carbons in a line at `deg`, [ [4 C]3 in 9 C ]2, each pair as the bracket tool draws it. */
  const sloping = (deg: number) => {
    const doc = new Doc(), c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
    const at = (k: number) => ({ x: 100 + k * 20 * c, y: 100 + k * 20 * s });
    doc.edit('d', () => {
      const a = Array.from({ length: 12 }, (_, i) => doc.addAtom(at(i).x, at(i).y));
      for (let i = 0; i < 11; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      for (const [i, j, bracketPair, repeat] of [[0.5, 9.5, 1, '2'], [2.5, 6.5, 2, '3']] as const) {
        const [l] = bracketsAround({ x1: at(i).x, y1: at(i).y - 12, x2: at(i).x + 30, y2: at(i).y + 12 }, 'square');
        const [, r] = bracketsAround({ x1: at(j).x - 30, y1: at(j).y - 12, x2: at(j).x, y2: at(j).y + 12 }, 'square');
        doc.addShape({ ...l, bracketPair });
        doc.addShape({ ...r, bracketPair, repeat });
      }
    });
    return doc;
  };
  // no source needed: the repeat groups counted out, 3 + 2 × (5 + 3 × 4) = 37
  it('keep their own halves however the chain slopes', () => {
    for (const deg of [0, 20, 30, 45, 60, 75]) {
      const doc = sloping(deg);
      expect(expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!.doc.atoms.size, `${deg}°`).toBe(37);
    }
  });
  const chain = (doc: Doc, y: number) => { const a = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(100 + i * 20, y)); for (let i = 0; i < 5; i++) doc.addBond(a[i].id, a[i + 1].id, 1); };
  const pair = (x1: number, x2: number, y: number, half: number) => bracketsAround({ x1, y1: y - half, x2, y2: y + half }, 'square');
  // no source needed: which bracket stands where
  it('pair on the next chain when a half is moved there', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      chain(doc, 100); chain(doc, 135);
      const [l, r] = pair(110, 150, 100, 20), [l2] = pair(110, 150, 135, 14);
      ids = [doc.addShape({ ...l, bracketPair: 1 }).id, doc.addShape({ ...r, y1: r.y1 + 35, y2: r.y2 + 35, bracketPair: 1, repeat: '3' }).id, doc.addShape(l2).id];
    });
    expect(repeatGroups(doc).map((g) => [g.label.id, g.other.id, g.inner.length])).toEqual([[ids[1], ids[2], 2]]);
  });
  // no source needed: which bracket stands where
  it('pair on the other arm of the same molecule when a half is moved there', () => {
    for (const down of [35, 60]) {
      const doc = new Doc();
      let ids: number[] = [];
      doc.edit('d', () => {
        chain(doc, 100); chain(doc, 100 + down);
        const [p, , , , , , q] = [...doc.atoms.keys()];
        doc.addBond(p, q, 1);
        const [l, r] = pair(110, 150, 100, 14), [l2] = pair(110, 150, 100 + down, 14);
        ids = [doc.addShape({ ...l, bracketPair: 1 }).id, doc.addShape({ ...r, y1: r.y1 + down, y2: r.y2 + down, bracketPair: 1, repeat: '3' }).id, doc.addShape(l2).id];
      });
      expect(repeatGroups(doc).map((g) => [g.label.id, g.other.id, g.inner.length]), String(down)).toEqual([[ids[1], ids[2], 2]]);
    }
  });
  // no source needed: which bracket stands where
  it('stay a pair beside single brackets on another chain', () => {
    const doc = new Doc();
    let right = 0, left = 0;
    doc.edit('d', () => {
      chain(doc, 100); chain(doc, 122);
      const [l, r] = pair(110, 190, 100, 20), [, close] = pair(110, 130, 119, 8), [open] = pair(170, 190, 119, 8);
      left = doc.addShape({ ...l, bracketPair: 1 }).id;
      right = doc.addShape({ ...r, bracketPair: 1, repeat: '3' }).id;
      doc.addShape(close); doc.addShape(open);
    });
    expect(repeatGroups(doc).filter((g) => g.label.id === right).map((g) => [g.other.id, g.inner.length])).toEqual([[left, 4]]);
  });
});
