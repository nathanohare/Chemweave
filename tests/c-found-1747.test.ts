// Problems the outside reviews of #1519, #1522, #1530 and #1535 found (coordinators issue 1747 and #321),
// those with no window: a counterion typed as text inside repeat brackets, the peaks of an imported
// table with a repeated heading, and how often the Live Preview reads a spectrum's picture.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { structures } from '../src/cli/ops';
import { parsePeakLists } from '../src/chem/nmr/check';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { descriptorSig } from '../src/editor/attached';
import { parseUserTable } from '../src/kb/tables';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, type DocText } from '../src/document/document';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { unbalancedIons } from '../src/chem/counterion';
import { expandNumbered, numberedLeft, repeatGroups, speciesDrawnOut } from '../src/chem/polymer';
import { inPolygon } from '../src/geom';
import { drawnOutMolfile } from '../src/chem/molfile';
import { chargedWithRepeats, placeSpecies } from '../src/chem/species';
import { plainMeasure } from '../src/chem/reaction';
import { drawingMolfileToKeep, engineMolfileOf, keptMolfileDoc, keptNumberedLeft, molfileToSave, readMolfile } from '../src/io/chem-formats';
import { insertText } from '../src/si/custom-text';
import { MemoryFolder } from '../src/si/folder';
import { rowFields } from '../src/si/ms-parse';
import { SiProject } from '../src/si/project';

const formula = async (doc: Doc): Promise<string> => (await structures(doc))[0].formula;

describe('a counterion typed as text inside repeat brackets', () => {
  /** CH3–[NH2⁺]–CH3 with brackets labeled `repeat` round the N, and Cl⁻ typed at a height, all one group. */
  function salt(repeat: string, y: number): Doc {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const a = doc.addAtom(0, 0), n = doc.addAtom(14, 0, 7, { charge: 1 }), b = doc.addAtom(28, 0);
      doc.addBond(a.id, n.id); doc.addBond(n.id, b.id);
      for (const x of [a, n, b]) doc.updateAtom(x.id, { grp: 1 });
      doc.addCaption({ x: 11, y, runs: [{ text: 'Cl' }, { text: '−', script: 'super' }], grp: 1 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 7, y1: 24, x2: 7, y2: -10 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 21, y1: -10, x2: 21, y2: 24, repeat } as never);
    });
    return doc;
  }

  // no source needed: atoms counted by hand from the drawing (the unit: N, 2 H and Cl; the ends: two CH3)
  it('counts in the unit, or once for each unit of a numbered group', async () => {
    expect(await formula(salt('n', 18))).toBe('C2H6(ClH2N)n');
    expect(await formula(salt('3', 18))).toBe('C2H12Cl3N3');
    // (too many units to draw out: counted by arithmetic, 6 + 2 × 5000 H)
    expect(await formula(salt('5000', 18))).toBe('C2H10006Cl5000N5000');
    // (typed outside the brackets, it is there once)
    expect(await formula(salt('3', 60))).toMatch(/^C2H12ClN3/);
    // (attached descriptors are calculated again when it is moved out of the brackets)
    const [inside, outside] = [18, 60].map((y) => { const d = salt('n', y); return descriptorSig(d, new Set(d.atoms.keys())); });
    expect(inside).not.toBe(outside);
  }, 120_000);

  it('is in a saved molfile once for each unit, inside the brackets, which read back as drawn', async () => {
    // (the library's file code asks for the browser's window)
    vi.stubGlobal('window', globalThis);
    const { libraryForms } = await import('../src/library/structures');
    vi.unstubAllGlobals();
    const atoms = (mb: string) => [...mb.matchAll(/^ +-?[\d.]+ +-?[\d.]+ +-?[\d.]+ ([A-Z][a-z]?) /gm)].map((m) => m[1]).sort().join('');
    for (const write of [(d: Doc) => molfileToSave(d, [...d.atoms.keys()]).molblock, (d: Doc) => drawingMolfileToKeep(d), (d: Doc) => libraryForms(d, { atoms: [...d.atoms.keys()], ions: [...d.captions.values()] }).molfile]) {
      const mb = write(salt('3', 18));
      // (no source needed: counted by hand from the drawing, a C at each end, and the N and Cl of each of the three units)
      expect(atoms(mb)).toBe('CCClClClNNN');
      const back = keptMolfileDoc(mb, new Doc().style)!;
      expect([...back.atoms.values()].map((a) => a.z).sort((a, b) => a - b)).toEqual([6, 6, 7, 17]);
      expect(repeatGroups(back).map((g) => [g.text, g.inner.length])).toEqual([['3', 2]]);
    }
    expect(molfileToSave(salt('3', 18), [1, 2, 3]).chargeLeft).toBeUndefined();
    // (a polymer's n keeps its one unit)
    expect(atoms(molfileToSave(salt('n', 18), [1, 2, 3]).molblock)).toBe('CCClN');
  });

  it('balances the charge of each unit, so there is no warning', () => {
    const left = (y: number) => { const d = salt('3', y), m = plainMeasure(d); return [...unbalancedIons(d, (id) => m.captionBox(d.captions.get(id)!), () => -1).values()]; };
    expect(left(18)).toEqual([]);
    // (typed outside the brackets, two are missing)
    expect(left(40)).toEqual([2]);
  });
});

describe('a counterion typed inside repeat brackets, in the harder cases', () => {
  /** CH3–[CH2CH2NH2⁺]–CH3 with brackets labeled `repeat`, `ion` typed in them, all one group; `end`: a carboxylate on the last carbon. */
  function amine(repeat: string, ion: string, end = false): Doc {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ids = [0, 14, 28, 42, 56].map((x, i) => doc.addAtom(x, 0, i === 3 ? 7 : 6, i === 3 ? { charge: 1 } : {}).id);
      if (end) ids.push(doc.addAtom(70, 0).id, doc.addAtom(84, 0, 8, { charge: -1 }).id);
      ids.slice(1).forEach((b, i) => doc.addBond(ids[i], b));
      if (end) { const o = doc.addAtom(70, -14, 8).id; doc.addBond(ids[5], o, 2); ids.push(o); }
      for (const id of ids) doc.updateAtom(id, { grp: 1 });
      doc.addCaption({ x: 26, y: 18, runs: [{ text: ion }, { text: '−', script: 'super' }], grp: 1 } as never);
      if (end) doc.addCaption({ x: 90, y: 18, runs: [{ text: 'Na' }, { text: '+', script: 'super' }], grp: 1 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 7, y1: 24, x2: 7, y2: -10 } as never);
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 49, y1: -10, x2: 49, y2: 24, repeat } as never);
    });
    return doc;
  }
  /** How many atoms of each element a molfile (V2000 or V3000) has, hydrogens left out. */
  const count = (mb: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const a of readMolfile(mb, { keepSup: true })!.atoms) if (a.sym !== 'H') out[a.sym] = (out[a.sym] ?? 0) + 1;
    return out;
  };

  // no source needed: atoms counted by hand (two CH3 ends; C2, N and the ion in each unit)
  it.each([['BF4', { B: 1, F: 4 }], ['PF6', { P: 1, F: 6 }], ['OTf', { C: 1, S: 1, O: 3, F: 3 }], ['NO3', { N: 1, O: 3 }], ['OAc', { C: 2, O: 2 }], ['ClO4', { Cl: 1, O: 4 }], ['HSO4', { S: 1, O: 4 }]] as [string, Record<string, number>][])('an ion of several atoms, %s, is in every unit of an SI compound, also once it is edited', (ion, own) => {
    const style = new Doc().style, want: Record<string, number> = { C: 2 };
    for (const [el, n] of [['C', 2], ['N', 1], ...Object.entries(own)] as [string, number][]) want[el] = (want[el] ?? 0) + 3 * n;
    const kept = drawingMolfileToKeep(amine('3', ion));
    expect(count(engineMolfileOf(kept, style))).toEqual(want);
    // (read back as drawn, the ion one label inside the brackets, and kept again)
    const back = keptMolfileDoc(kept, style)!;
    expect(repeatGroups(back).map((g) => [g.text, g.inner.length, g.crossing.length])).toEqual([['3', 4, 2]]);
    expect(count(engineMolfileOf(drawingMolfileToKeep(back), style))).toEqual(want);
  });

  it('is in every unit of an SI compound with 600 units, whose drawing is not drawn out again', () => {
    // no source needed: atoms counted by hand (600 units of C2, N and Cl, and two CH3)
    expect(count(engineMolfileOf(drawingMolfileToKeep(amine('600', 'Cl')), new Doc().style))).toEqual({ C: 1202, N: 600, Cl: 600 });
  });

  it('is not copied for every unit when that comes to more than 2,000 atoms: the group stays as it is drawn', async () => {
    // no source needed: atoms counted by hand (one C2, N and BF4 in the unit, and two CH3; 600 units have 3,000 atoms of BF4)
    const drawn = (n: string, ion: string) => { const d = amine(n, ion); return { d, ids: [...d.atoms.keys()], ions: placeSpecies(d, [...d.captions.values()]) }; };
    const big = drawn('600', 'BF4'), one = { C: 4, N: 1, B: 1, F: 4 };
    expect(count(molfileToSave(big.d, big.ids).molblock)).toEqual(one);
    expect(count(drawingMolfileToKeep(big.d))).toEqual(one);
    expect(keptNumberedLeft(drawingMolfileToKeep(big.d), new Doc().style)).toBe(true);
    // (so no SMILES or weight of one unit is given for it, and the formula is counted from one unit)
    expect(drawnOutMolfile(big.d, big.ids, { species: big.ions }).repeatLeft).toBe(true);
    expect(numberedLeft(big.d, big.ids, repeatGroups(big.d), big.ions)).toBe(true);
    expect((await structures(big.d))[0].formula).toBe('C1202H3606B600F2400N600');
    // (400 units have 2,000 atoms of BF4)
    const fits = drawn('400', 'BF4');
    expect(count(molfileToSave(fits.d, fits.ids).molblock)).toEqual({ C: 802, N: 400, B: 400, F: 1600 });
    expect(drawnOutMolfile(fits.d, fits.ids, { species: fits.ions }).repeatLeft).toBeUndefined();
    // (and many ions typed in one unit count together)
    const many = drawn('400', 'Cl');
    many.d.edit('Type', () => { for (let i = 0; i < 9; i++) many.d.addCaption({ x: 26, y: 18, runs: [{ text: 'Cl' }, { text: '−', script: 'super' }], grp: 1 } as never); });
    expect(count(molfileToSave(many.d, many.ids).molblock)).toEqual({ C: 4, N: 1, Cl: 10 });
  }, 60_000);

  it('is counted, with the others, beside a charged end that balances the one unit drawn', async () => {
    // no source needed: atoms counted by hand (CH3, three C2H4NH2 and Cl, CH2, CO2 and Na)
    expect((await structures(amine('3', 'Cl', true)))[0].formula).toBe('C9H23Cl3N3NaO2');
    vi.stubGlobal('window', globalThis);
    const { withSalts } = await import('../src/library/structures');
    vi.unstubAllGlobals();
    const doc = amine('3', 'Cl', true);
    expect(withSalts(doc, [{ atoms: [...doc.atoms.keys()] }])[0].ions.length).toBe(2);
    // (a structure with no charge once every unit is counted takes none)
    expect(chargedWithRepeats(doc, [...doc.atoms.keys()], [])).toBe(false);
  }, 60_000);

  /** Two units side by side in a chain, N⁺ in the first, their brackets lying over each other, and Cl⁻ typed at `x`. */
  function pair(first: string, second: string, x = 28): Doc {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ids = [0, 14, 28, 42, 56, 70].map((at, i) => doc.addAtom(at, 0, i === 1 ? 7 : 6, i === 1 ? { charge: 1 } : {}).id);
      ids.slice(1).forEach((b, i) => doc.addBond(ids[i], b));
      for (const id of ids) doc.updateAtom(id, { grp: 1 });
      doc.addCaption({ x, y: 18, runs: [{ text: 'Cl' }, { text: '−', script: 'super' }], grp: 1 } as never);
      // (each pair one shape, its other half 0.6 of its height to the left: x 2 to 38 and 30 to 66)
      for (const [at, repeat] of [[38, first], [66, second]] as [number, string][]) doc.addShape({ kind: 'bracket', bracket: 'square', pair: true, x1: at, y1: -20, x2: at, y2: 40, repeat } as never);
    });
    return doc;
  }

  it('belongs to one of two units whose brackets lie over each other', async () => {
    for (const x of [31, 34, 37]) {
      const doc = pair('3', '4'), groups = repeatGroups(doc);
      expect(groups.map((g) => g.inner.length)).toEqual([2, 2]);
      const at = { x, y: 14 };
      expect(groups.filter((g) => inPolygon(at, g.poly)).length).toBe(2);
      // (once for each unit of one group, 3 or 4, never the 12 of both)
      expect([3, 4]).toContain(speciesDrawnOut([at], expandNumbered(doc, doc.atoms.keys(), groups)).length);
    }
    // no source needed: counted by hand (the ends: two CH3; the Cl in one unit)
    expect(await formula(pair('m', 'n'))).toMatch(/^C2H6\(/);
  }, 60_000);
});

describe('an imported table with the heading 1H twice', () => {
  // (ethyl acetate in CDCl3: 2.05 and 4.12; acetone 2.17: Organometallics 2010, 29, 2176, Table 1)
  it('names every peak by its impurity', () => {
    const t = parseUserTable('Solvent\tImpurity\t1H\t1H\nCDCl3\tEthyl acetate\t2.05\t4.12\nCDCl3\tAcetone\t2.17\t', 'Mine', 'mine')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Solvent', 'Impurity', '1H', '1H (2)']);
    expect(importedPeaks(JSON.stringify([t]), 'CDCl3', '1H')).toEqual([{ name: 'Ethyl acetate', shift: 2.05 }, { name: 'Ethyl acetate', shift: 4.12 }, { name: 'Acetone', shift: 2.17 }]);
    // (a number of the heading's own stays)
    const own = parseUserTable('Solvent\t1H Adduct (2)\t1H Adduct (3)\nCDCl3\t2.05\t4.12', 'Mine', 'mine')!;
    expect(importedPeaks(JSON.stringify([own]), 'CDCl3', '1H').map((p) => p.name)).toEqual(['Adduct (2)', 'Adduct (3)']);
    const names = (a: string, b: string) => importedPeaks(JSON.stringify([parseUserTable(`Solvent\tImpurity\t${a}\t${b}\nCDCl3\tUnknown A\t2.05\t4.12`, 'Mine', 'mine')!]), 'CDCl3', '1H').map((p) => p.name);
    expect(names('1H NMR', '1H nmr')).toEqual(['Unknown A', 'Unknown A']);
    // (also beside the same heading without a number)
    const both = parseUserTable('Solvent\t1H Adduct\t1H Adduct (5)\nCDCl3\t2.05\t4.12', 'Mine', 'mine')!;
    expect(importedPeaks(JSON.stringify([both]), 'CDCl3', '1H').map((p) => p.name)).toEqual(['Adduct', 'Adduct (5)']);
  });
});

describe('numbers in reports', () => {
  const checkNmrText = (t: string) => parsePeakLists(t)[0].peaks.map((p) => p.value);
  it('Check NMR Data does not read a temperature given in both units as a proton shift', () => {
    expect(checkNmrText('1H NMR (400 MHz, CDCl3) (δ 20 (293 K)): 7.26 (s, 1H)')).toEqual([7.26]);
    for (const t of ['20.0 (293.15 K)', '20.0 (293 K)', '5.0 (278.15 K)']) expect(checkNmrText(`1H NMR (400 MHz, CDCl3) (δ ${t}): 7.26 (s, 1H)`), t).toEqual([7.26]);
    // (a shift with the temperature it was measured at is one)
    expect(checkNmrText('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.95 (280 K)')).toEqual([7.26, 6.95]);
  });
  it('a four-part ratio in a table cell is read whole however its colons are spaced', () => {
    expect(rowFields({ dr: '70 : 20:5 : 5' }).dr).toBe('70:20:5:5');
    for (const t of ['70:20:5 : 5', '70:20:5: 5', '70:20:5 :5', '70 : 20 : 5:5', '70: 20: 5:5', '70: 20: 5 :5']) expect(rowFields({ dr: t }).dr, t).toBe('70:20:5:5');
    expect(rowFields({ dr: '90 : 5:5' }).dr).toBe('90:5:5');
    expect(rowFields({ dr: '90:5:5a' }).dr).toBe('90:5:5');
    // (what comes after its last colon is no part when it has a unit or a word)
    for (const t of ['23 mg', '5%', '85 %', '2 h', '1H NMR']) expect(rowFields({ dr: `90:5:5 : ${t}` }).dr, t).toBe('90:5:5');
  });
});

describe('text typed in the Live Preview', () => {
  it('does not repeat the pages left out before it', () => {
    const t = { ...newDocument(), runs: [{ text: 'Ethanol' }], paras: [{ leftOut: { pages: 3, heads: [] } }] } as unknown as DocText;
    expect(insertText(t, 7, '\nmore\nand more').paras.map((x) => x.leftOut?.pages)).toEqual([3, undefined, undefined]);
  });
});

describe('the Live Preview of a project in the browser', () => {
  it('counts each spectrum\'s pages once while its file stays the same', async () => {
    const root = join(__dirname, 'fixtures', 'si-example'), f = new MemoryFolder('si-example');
    const walk = (d: string): void => {
      for (const name of readdirSync(d)) {
        const p = join(d, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name !== 'README.md') f.files.set(relative(root, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    walk(root);
    const spectrum = 'sections/s-972b3c47_synthesis-and-charac/compounds/c-26c39a99_1-phenylethan/spectra/2a_1H.pdf';
    const pdf = () => new Uint8Array([37, 80, 68, 70]);
    f.files.set(spectrum, pdf());
    const p = await SiProject.open(f);
    const page = { src: 'data:image/png;base64,AAAA', w: 792, h: 612 };
    const pages = vi.fn(async () => [page]);
    const layout = (t: DocText) => new DocLayouter({ measure: (s: string, size: number) => s.length * size * 0.5, sizeOf: () => ({ w: 10, h: 10 }) }).layout(t);
    const host = { contentsOf: () => null, sizeOf: () => ({ w: 108, h: 79.2 }), facts: async (mols: unknown[]) => mols.map(() => null), counts: { pages, laid: async (d: DocText) => layout(d).pages.length } } as unknown as CompileHost;
    const reads = vi.spyOn(f, 'readBytes');
    const times = () => reads.mock.calls.filter(([rel]) => rel === spectrum).length;
    const preview = async (): Promise<number> => { const was = times(); await compileSi(p, host, { kind: 'whole' }); return times() - was; };
    const first = await preview();
    // (once to count its pages, and once for the page the section's heading is laid out with, made anew each time from
    // the first four spectra at most)
    expect(first).toBe(2);
    expect(await preview()).toBe(1);
    // (changed, even to one of the same size, it is read again)
    f.files.set(spectrum, pdf());
    expect(await preview()).toBe(first);
  }, 60_000);
});
