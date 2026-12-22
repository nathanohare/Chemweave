// @vitest-environment jsdom
//
// Low-severity findings on NMR headers, electron counts, CDX files and the command line (coordinators #1748).
// Every report and drawing is made here. Outside facts used:
// - Palladium(II) acetate is Pd(II), d8, with two X ligands (12 electrons as drawn, each acetate on one oxygen):
//   M. L. H. Green, J. Organomet. Chem. 1995, 500, 127.
// - The lock's solvent is not the sample's; shifts of acetone-d6 and CDCl3: Organometallics 2010, 29, 2176.

import { describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { countElectrons, ligandKey } from '../src/chem/electrons';
import { parsePeakLists } from '../src/chem/nmr/check';
import { frequency, headerSolvent, headerWritten, peaks, solventOf } from '../src/si/nmr';
import { cdxmlToCdx } from '../src/io/cdx';
import { compareDrawings } from '../src/cli/compare';
import { addFigure } from '../src/cli/figures';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

describe('the solvent of an NMR report whose bracket names the lock', () => {
  it('is the sample\'s, not the lock\'s', () => {
    for (const lock of ['(CDCl3 lock)', '[CDCl3 lock]', '(CDCl3 external lock)', '(CDCl3, lock)']) {
      const t = `1H NMR (400 MHz, acetone ${lock}) δ 2.05 (s, 3H)`;
      expect(headerSolvent(t)?.name, t).toBe('acetone-d6');
      expect(solventOf(t), t).toBe('acetone-d6');
      expect(parsePeakLists(t)[0].solvent, t).toBe('acetone-d6');
    }
    // (with a temperature after the bracket, and no space before "lock")
    expect(solventOf('1H NMR (400 MHz, acetone (CDCl3 lock) at 25 °C) δ 2.05 (s, 3H)')).toBe('acetone-d6');
    // (also with the solvent outside the header)
    expect(solventOf('1H NMR (400 MHz) in acetone (CDCl3 lock) δ 2.05 (s, 3H)')).toBe('acetone-d6');
    // (with no other solvent named, the bracket's is still the one read)
    expect(headerSolvent('1H NMR (400 MHz, sample (CDCl3)) δ 7.26 (s, 1H)')?.name).toBe('CDCl3');
  });
  it('is left out of a 2H report\'s solvent, also written with a comma or a word before lock', () => {
    for (const h of ['CHCl3 (D2O external lock)', 'CHCl3 (D2O, lock)', 'CHCl3 (D2O,lock)', 'CHCl3 [D2O external lock]']) expect(headerWritten(`2H NMR (61 MHz, ${h}) δ 7.26`), h).toBe('CHCl3');
  });
});

describe('an NMR report beside a literature comparison', () => {
  it('has its own header read, also with a semicolon in it', () => {
    for (const own of ['(400 MHz; CDCl3)', '(CDCl3; 400 MHz)', '(400 MHz, CDCl3)']) {
      const t = `1H NMR; cf. lit.12 (300 MHz, C6D6); ${own} δ 7.26 (s, 1H)`;
      expect(headerSolvent(t)?.name, t).toBe('CDCl3');
      expect(frequency(t), t).toBe(400);
      expect(parsePeakLists(t)[0].solvent, t).toBe('CDCl3');
    }
  });
});

describe('a temperature in both units after the δ', () => {
  it('is no shift, with the second in square brackets', () => {
    expect(peaks('13C NMR (101 MHz, CDCl3) δ 298 [25 °C]: 171.4, 60.5').map((p) => p.shift)).toEqual([171.4, 60.5]);
    expect(peaks('13C NMR (101 MHz, CDCl3) δ 25 [298 K]: 171.4, 60.5').map((p) => p.shift)).toEqual([171.4, 60.5]);
    // (a shift with a note in square brackets stays)
    expect(peaks('13C NMR (101 MHz, CDCl3) δ 171 [C=O], 25 [298 K], 14').map((p) => p.shift)).toEqual([171, 25, 14]);
  });
});

describe('electrons of a metal with anions kept under their names', () => {
  const count = (label: string, group: string, metal: number) => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, 46, metal ? { charge: metal } : {}).id;
      for (const x of [-20, 20]) doc.addBond(doc.addAtom(x, 0, 8, { label, group }).id, m);
      return m;
    });
    const [c] = countElectrons(doc, id);
    return [c.classification, c.oxidation, c.electrons];
  };
  it('Pd(OAc)2 is MX2 and Pd(acac)2 ML2X2, both Pd(II) and neutral', () => {
    // (acac is LX: Green, as above; Pd(acac)2 has 16 electrons, square planar d8)
    expect(count('OAc', '[O-]C(C)=O', 2)).toEqual(['MX₂', 2, 12]);
    expect(count('acac', '[O-]C(C)=CC(C)=O', 2)).toEqual(['ML₂X₂', 2, 16]);
  });
  // no source needed: a file's own setting is kept
  it('a type set by hand while the acetate was read as L is still used, and changes no bridging acetate', () => {
    const doc = new Doc(), typed = { types: { 'OAc|L': 'LX' }, charge: 0 };
    const pd = doc.edit('Draw', () => {
      const m = doc.addAtom(0, 0, 46, { charge: 2, ecount: typed }).id;
      for (const x of [-20, 20]) doc.addBond(doc.addAtom(x, 0, 8, { label: 'OAc', group: '[O-]C(C)=O' }).id, m);
      return m;
    });
    expect(countElectrons(doc, pd).map((c) => [c.classification, c.oxidation, c.electrons])).toEqual([['ML₂X₂', 2, 16]]);
    // (a terminal acetate, X, beside one that gives L)
    const both = new Doc();
    const at = both.edit('Draw', () => {
      const [a, b] = [0, 80].map((x) => both.addAtom(x, 0, 46, { charge: 2 }).id), oac = (x: number, y: number) => both.addAtom(x, y, 8, { label: 'OAc', group: '[O-]C(C)=O' }).id;
      for (const [y, p, q] of [[20, a, b], [-20, b, a]]) { const o = oac(40, y); both.addBond(o, p); both.addBond(o, q, 1, 'dative'); }
      both.addBond(oac(-20, 0), a);
      return a;
    });
    const row = countElectrons(both, at)[0].ligands;
    expect(new Set(row.map(ligandKey))).toEqual(new Set(['OAc|X', 'OAc|L']));
  });
  it('an acetate between two Pd is X to one and L to the other, however its second bond is drawn; acetic acid is L', () => {
    // (Pd2(μ-OAc)2(OAc)2: MLX2 at each Pd, Pd(II), 14 electrons; Green, as above)
    for (const second of ['solid', 'dative'] as const) {
      const doc = new Doc();
      const pd = doc.edit('Draw', () => {
        const [a, b] = [0, 80].map((x) => doc.addAtom(x, 0, 46, { charge: 2 }).id);
        const oac = (x: number, y: number) => doc.addAtom(x, y, 8, { label: 'OAc', group: '[O-]C(C)=O' }).id;
        for (const [y, p, q] of [[20, a, b], [-20, b, a]]) { const o = oac(40, y); doc.addBond(o, p); doc.addBond(o, q, 1, second); }
        doc.addBond(oac(-20, 0), a);
        doc.addBond(oac(100, 0), b);
        return [a, b];
      });
      for (const m of pd) { const c = countElectrons(doc, m); expect(c.map((x) => [x.classification, x.oxidation, x.electrons]), second).toEqual([['MLX₂', 2, 14], ['MLX₂', 2, 14]]); }
    }
    expect(count('OAc', 'O=C(C)O', 0)).toEqual(['ML₂', 0, 14]);
  });
});

describe('saving a CDX file', () => {
  it('says when the document\'s or a page\'s comment has characters it can\'t hold', () => {
    const xml = (doc: string, page: string) => `<?xml version="1.0"?><CDXML Comment="${doc}"><page id="1" Comment="${page}"/></CDXML>`;
    const notes = (doc: string, page: string) => { const n: string[] = []; cdxmlToCdx(xml(doc, page), n); return n.filter((x) => /can't hold/.test(x)); };
    expect(notes('温度', '')).toHaveLength(1);
    expect(notes('', '温度')).toHaveLength(1);
    expect(notes('25 °C', 'room')).toEqual([]);
  });
});

describe('compare_drawings', () => {
  it('tells an S-shaped arrow in a frame from its mirror image', async () => {
    const drawing = (up: number) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const a = doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 90, y: 0 }, bez: [{ x: 30, y: 40 * up }, { x: 60, y: -40 * up }] } as Partial<Arrow> as never);
        doc.addShape({ kind: 'rect', x1: -10, y1: -50, x2: 100, y2: 50, frame: { atoms: [], captions: [], arrows: [a.id], shapes: [] } } as never);
      });
      return { name: 'drawing', doc };
    };
    const same = await compareDrawings(drawing(1), drawing(1)), other = await compareDrawings(drawing(1), drawing(-1));
    expect(same.summary.changed).toBe(0);
    expect(other.summary.changed).toBe(1);
  });
});

describe('add_figure', () => {
  it('takes a true-or-false setting given as text, and refuses any other', async () => {
    const lines = async (v: unknown) => { const doc = new Doc(); const { id } = await addFigure(doc, 'tlc', { lines: v }); return doc.shapes.get(id)!.plate!.lines; };
    expect(await lines('false')).toBe(false);
    expect(await lines('True')).toBe(true);
    expect(await lines(false)).toBe(false);
    await expect(lines('maybe')).rejects.toThrow('"lines" must be true or false');
    // (also a molecular orbital diagram's, and a lane's or spot's own)
    const mo = async (relative: unknown) => { const doc = new Doc(); const { id } = await addFigure(doc, 'mo', { levels: [{ label: 'a', energy: 0.2 }, { label: 'b', energy: 0.8 }], relative }); return doc.shapes.get(id)!.plate!.mo!.levels.map((l) => l.e); };
    expect(await mo('false')).toEqual(await mo(false));
    expect(await mo('true')).toEqual([0.2, 0.8]);
    await expect(addFigure(new Doc(), 'mo', { levels: [{ label: 'a', energy: -5 }, { label: 'b', energy: 0.8 }], relative: 'maybe' })).rejects.toThrow('"relative" must be true or false');
    const ladder = async (v: unknown) => { const doc = new Doc(); const { id } = await addFigure(doc, 'gel', { lanes: [{ label: 'M', bands: [500], ladder: v }] }); return !!doc.shapes.get(id)!.plate!.lanes[0].ladder; };
    expect([await ladder('false'), await ladder('true')]).toEqual([false, true]);
  });
});
