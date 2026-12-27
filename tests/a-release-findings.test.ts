// Fixes for findings on changes merged on 12-22: the text list's chart names, a contracted ligand kept as its
// anion, and repeat brackets of structures side by side on an energy diagram.
//
// CH3-[CH2]4-CH3 is hexane, C6H14 (PubChem CID 8058); with six CH2 it is octane, C8H18 (PubChem CID 356).
import { describe, expect, it } from 'vitest';
import { Contents, Doc, type Shape } from '../src/model';
import { ENERGY_DEFAULTS, EnergyData, plotFromBox, putEnergy } from '../src/design/energy';
import { POINTS } from '../src/editor/arrange';
import { repeatGroups } from '../src/chem/polymer';
import { bracketsAround, shapeBox } from '../src/objects';
import { countElectrons, ligandKey } from '../src/chem/electrons';
import { captionTexts, structures } from '../src/cli/ops';
import type { Series } from '../src/sheet/chart';
import { newChartBox } from '../src/sheet/chart-box';

const L = 14.4;

describe('the text of a chart', () => {
  const chartDoc = (cells: string[][], series: (first: Series) => Series[]) => {
    const box = newChartBox('column', 200, 120, [['Catalyst', 'Yield (%)'], ['A', '78'], ['B', '85']]);
    box.chart.series = series(box.chart.series[0]);
    const doc = new Doc();
    doc.edit('Chart', () => { doc.addShape({ kind: 'chart', x1: 0, y1: 0, x2: 200, y2: 120, chart: { ...box, cells } } as never); });
    return doc;
  };
  /** The text list, and how many times a map (a sheet's cells are one) was read for it. */
  const listed = (doc: Doc) => {
    const get = Map.prototype.get;
    let reads = 0;
    Map.prototype.get = function (this: Map<unknown, unknown>, key: unknown) { reads++; return get.call(this, key); };
    try { return { texts: captionTexts(doc), reads }; } finally { Map.prototype.get = get; }
  };

  it('has its series\' names, without the data under them being read', () => {
    // (a far cell in use: the series are over many cells, nearly all empty)
    const cells: string[][] = [['Catalyst', 'Yield (%)'], ['A', '78'], ['B', '85']];
    while (cells.length < 5000) cells.push([]);
    cells.push(['', '1']);
    const doc = chartDoc(cells, (s) => Array.from({ length: 60 }, (_, i) => ({ ...s, y: '=Sheet1!$B$2:$B$5001', x: '=Sheet1!$A$2:$A$5001', ...(i ? { name: `Run ${i}` } : {}) })));
    const { texts, reads } = listed(doc);
    expect(texts).toEqual(expect.arrayContaining(['Yield (%)', 'Run 1', 'Run 59']));
    expect(reads).toBeLessThan(20_000);
  });
  it('has the names typed in its cells, without its formulas being worked out', () => {
    const doc = chartDoc([['Catalyst', 'Yield (%)'], ['A', '=SUM(SEQUENCE(50000))'], ['B', '85']], (s) => [s, { ...s, name: '=Sheet1!$B$2' }]);
    const { texts, reads } = listed(doc);
    expect(texts).toEqual(expect.arrayContaining(['Yield (%)', 'Series 2']));
    expect(texts.join()).not.toContain('1250025000');
    expect(reads).toBeLessThan(20_000);
  });
});

describe('a contracted ligand kept as its anion', () => {
  const complex = (charge: number, label: string, group: string | undefined, n: number) => {
    const doc = new Doc();
    let m = 0;
    doc.edit('Draw', () => {
      m = doc.addAtom(0, 0, 26, charge ? { charge } : {}).id;
      for (let i = 0; i < n; i++) {
        const a = doc.addAtom(Math.cos((i * 2 * Math.PI) / n) * L, Math.sin((i * 2 * Math.PI) / n) * L, 6, { label, ...(group ? { group } : {}) });
        doc.addBond(a.id, m, 1);
      }
    });
    const c = countElectrons(doc, m)[0];
    return { oxidation: c.oxidation, dn: c.dn, electrons: c.electrons, charge: c.charge };
  };
  it('gives its charge to the bond it shares, not to the metal as well', () => {
    // Fe(acac)3 is iron(III) acetylacetonate (CAS 14024-18-1), d5; each acac is an LX ligand (J. Chem.
    // Educ. 2014, 91, 807), so 8 + 3 × 3 = 17 electrons
    const iron3 = { oxidation: 3, dn: 5, electrons: 17, charge: 0 };
    expect(complex(3, 'acac', '[O-]C(C)=CC(C)=O', 3)).toEqual(iron3);
    expect(complex(3, 'acac', 'O=C(C)C=C(C)[O-]', 3)).toEqual(iron3);
    // (the same complex drawn with neither charge)
    expect(complex(0, 'acac', 'OC(C)=CC(C)=O', 3)).toEqual(iron3);
    expect(complex(0, 'acac', undefined, 3)).toEqual(iron3);
    // salen is a dianion, L2X2: [Fe(salen)]+ is iron(III)
    expect(complex(3, 'salen', '[O-]c1ccccc1C=NCCN=Cc1ccccc1[O-]', 1)).toMatchObject({ oxidation: 3, charge: 1 });
  });
  it('given by an arrow, keeps the type and charge set by hand in a saved file', () => {
    // (three acac⁻ by arrows, set to LX with no charge on the complex; the file has them under the type they were read as, L)
    const doc = new Doc();
    let m = 0;
    doc.edit('Draw', () => {
      m = doc.addAtom(0, 0, 26, { charge: 3, ecount: { charge: 0, types: { 'acac|L': 'LX' } } }).id;
      for (let i = 0; i < 3; i++) {
        const a = doc.addAtom(Math.cos((i * 2 * Math.PI) / 3) * L, Math.sin((i * 2 * Math.PI) / 3) * L, 6, { label: 'acac', group: '[O-]C(C)=CC(C)=O' });
        doc.addBond(a.id, m, 1, 'dative');
      }
    });
    const c = countElectrons(doc, m)[0];
    expect({ oxidation: c.oxidation, dn: c.dn, electrons: c.electrons, charge: c.charge }).toEqual({ oxidation: 3, dn: 5, electrons: 17, charge: 0 });
    expect(c.ligands.map((r) => [r.type, r.count, ligandKey(r)])).toEqual([['LX', 3, 'acac|L']]);
  });
});

/** CH3-[CH2]n-CH3 (with more CH2 after the brackets for more `atoms`) drawn flat with square brackets `tall` points past the CH2 above and below. */
function chain(label: string, tall: number, atoms = 3): Contents {
  const d = new Doc();
  d.edit('Draw', () => {
    const a = Array.from({ length: atoms }, (_, i) => d.addAtom(i * L, 0, 6).id);
    for (let i = 1; i < atoms; i++) d.addBond(a[i - 1], a[i], 1);
    const [l, r] = bracketsAround({ x1: L - 5, y1: -tall, x2: L + 5, y2: tall }, 'square');
    d.addShape(l); d.addShape({ ...r, repeat: label });
  });
  return d.contents();
}

describe('repeat brackets of two structures at one level of an energy diagram', () => {
  const diagram = (tall: number, second = tall, atoms = 3) => {
    const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 260, h: 150, paths: ['4', '6'].map((n, i) => ({ name: `P${i}`, color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 12, drawn: chain(n, i ? second : tall, atoms) }, { label: 'P', g: -5 - i }] })) };
    const doc = new Doc();
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, POINTS, data, { x: 100, y: 100 }); });
    const again = () => doc.edit('Energy', () => {
      const s = doc.shapes.get(id)!, e = structuredClone(s.energy!);
      e.paths[0].points[2].g = -9;
      putEnergy(doc, POINTS, e, plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength).at, id);
    });
    return { doc, id, again };
  };
  // (what the diagram keeps of each, and how many atoms each pair of brackets on it is round)
  const formulas = async (doc: Doc, id: number) => (await Promise.all(doc.shapes.get(id)!.energy!.paths.map((p) => { const d = new Doc(); d.restoreContents(structuredClone(p.points[1].drawn!)); return structures(d); }))).map((s) => s[0].formula);
  const held = (doc: Doc) => repeatGroups(doc).map((g) => `${g.label.repeat}: ${g.inner.length}`).sort();
  const BOTH = ['C6H14', 'C8H18'], ONE_EACH = ['4: 1', '6: 1'];

  it('keep their counts when another level is changed, with taller brackets too', async () => {
    for (const tall of [6, 17, 30]) {
      const { doc, id, again } = diagram(tall);
      expect(held(doc)).toEqual(ONE_EACH);
      for (let i = 0; i < 2; i++) {
        again();
        expect(await formulas(doc, id)).toEqual(BOTH);
        expect(held(doc)).toEqual(ONE_EACH);
      }
    }
  });

  it('keep them in a diagram saved with one structure over the other', async () => {
   for (const [first17, second17] of [[17, 17], [17, 6], [6, 17]]) {
    const { doc, id, again } = diagram(first17, second17);
    // (as they were drawn before: the second one's atoms one bond length from the first one's)
    doc.edit('Move', () => {
      const [first, second] = doc.shapes.get(id)!.frame!.speciesAtoms!, y = (ids: number[]) => doc.atoms.get(ids[0])!.y;
      const dy = y(first) - L - y(second);
      const mark = [...doc.shapes.values()].filter((s) => s.kind === 'bracket').filter((s) => Math.abs((s.y1 + s.y2) / 2 - y(second)) < 1);
      expect(mark).toHaveLength(2);
      for (const s of mark) doc.updateShape(s.id, { y1: s.y1 + dy, y2: s.y2 + dy });
      doc.moveAtoms(second, 0, dy);
    });
    for (let i = 0; i < 2; i++) {
      again();
      expect(await formulas(doc, id)).toEqual(BOTH);
      expect(held(doc)).toEqual(ONE_EACH);
    }
   }
  });

  it('keep a structure\'s count when one of its brackets is moved or resized by hand', async () => {
    const shift = (doc: Doc, s: Shape, x: number, y: number) => doc.updateShape(s.id, { x1: s.x1 + x, x2: s.x2 + x, y1: s.y1 + y, y2: s.y2 + y });
    const taller = (doc: Doc, s: Shape) => { const by = s.y1 < s.y2 ? 3 : -3; doc.updateShape(s.id, { y1: s.y1 - by, y2: s.y2 + by }); };
    type Group = ReturnType<typeof repeatGroups>[number];
    const byHand: ((doc: Doc, g: Group) => void)[] = [
      ...[0.5, 1, 2, 4, -1].map((x) => (doc: Doc, g: Group) => shift(doc, g.label, x, 0)), (doc, g) => shift(doc, g.label, 0, 2), (doc, g) => shift(doc, g.other, -2, 0),
      (doc, g) => taller(doc, g.label), (doc, g) => taller(doc, g.other), (doc, g) => { shift(doc, g.label, 2, 0); shift(doc, g.other, 2, 0); },
    ];
    for (const tall of [6, 17]) for (const which of ['4', '6']) for (const [k, change] of byHand.entries()) {
      const { doc, id, again } = diagram(tall);
      doc.edit('Change', () => change(doc, repeatGroups(doc).find((g) => g.text === which)!));
      for (let i = 0; i < 3; i++) {
        again();
        expect(await formulas(doc, id), `${tall} points, ${which}, change ${k}, drawn again ${i + 1}`).toEqual(BOTH);
        expect(held(doc)).toEqual(ONE_EACH);
      }
    }
    // (the closing bracket dragged over one more CH2 of a chain of six: CH3-[CH2CH2]n-CH2CH2CH3, C12H26 and C16H34 for 4 and 6)
    for (const [which, at, now] of [['4', 0, 'C12H26'], ['6', 1, 'C16H34']] as const) {
      const { doc, id, again } = diagram(17, 17, 6);
      doc.edit('Change', () => shift(doc, repeatGroups(doc).find((g) => g.text === which)!.label, L, 0));
      for (let i = 0; i < 3; i++) { again(); expect((await formulas(doc, id))[at]).toBe(now); }
    }
  }, 60_000);

  it('go with a structure that is deleted, when the other one is drawn again with another level', async () => {
    // (it stays deleted, coordinators #2237: the other keeps its own brackets and count, none left behind or doubled)
    for (const tall of [6, 17]) for (const which of [0, 1]) {
      const { doc, id, again } = diagram(tall);
      doc.edit('Delete', () => { for (const x of doc.shapes.get(id)!.frame!.speciesAtoms![which]) doc.removeAtom(x); });
      for (let i = 0; i < 3; i++) {
        again();
        const left = doc.shapes.get(id)!.energy!.paths[1 - which].points[1].drawn!, d = new Doc();
        d.restoreContents(structuredClone(left));
        expect((await structures(d))[0].formula).toBe(BOTH[1 - which]);
        expect(doc.shapes.get(id)!.energy!.paths[which].points[1].drawn).toBeUndefined();
        expect(held(doc)).toEqual([ONE_EACH[1 - which]]);
        expect([...doc.shapes.values()].filter((s) => s.kind === 'bracket')).toHaveLength(2);
      }
    }
  });

  it('do not count for the other structure once an atom is moved out of them, or one of them is deleted', async () => {
    const byHand: ((doc: Doc, g: ReturnType<typeof repeatGroups>[number]) => void)[] = [
      (doc, g) => doc.moveAtoms(g.inner, 0, 9), (doc, g) => doc.moveAtoms(g.inner, 0, -40), (doc, g) => doc.removeAtom(g.inner[0]),
      (doc, g) => doc.removeShape(g.other.id), (doc, g) => doc.removeShape(g.label.id),
    ];
    for (const tall of [6, 10, 12, 14, 17, 30]) for (const which of ['4', '6']) for (const [k, change] of byHand.entries()) {
      const { doc, id, again } = diagram(tall);
      const other = which === '4' ? 1 : 0;
      doc.edit('Change', () => change(doc, repeatGroups(doc).find((g) => g.text === which)!));
      for (let i = 0; i < 4; i++) {
        again();
        const what = `${tall} points, ${which}, change ${k}, drawn again ${i + 1}`;
        expect((await formulas(doc, id))[other], what).toBe(BOTH[other]);
        expect(repeatGroups(doc).filter((g) => g.inner.length && g.text !== which).map((g) => g.inner.length), what).toEqual([1]);
        // (moved within its tall brackets, the atom is still theirs)
        if (repeatGroups(doc).some((g) => g.text === which && g.inner.length)) expect(await formulas(doc, id), what).toEqual(BOTH);
      }
    }
  }, 60_000);

  it('brackets emptied by hand stay on the drawing when it is drawn again', () => {
    const { doc, again } = diagram(6);
    doc.edit('Delete', () => doc.removeAtom(repeatGroups(doc)[0].inner[0]));
    again();
    expect([...doc.shapes.values()].filter((s) => s.kind === 'bracket')).toHaveLength(4);
  });
});
