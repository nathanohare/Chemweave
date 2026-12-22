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
import { insertText } from '../src/si/custom-text';
import { MemoryFolder } from '../src/si/folder';
import { rowFields } from '../src/si/ms-parse';
import { SiProject } from '../src/si/project';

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
  const formula = async (doc: Doc): Promise<string> => (await structures(doc))[0].formula;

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
});

describe('an imported table with the heading 1H twice', () => {
  // (ethyl acetate in CDCl3: 2.05 and 4.12; acetone 2.17: Organometallics 2010, 29, 2176, Table 1)
  it('names every peak by its impurity', () => {
    const t = parseUserTable('Solvent\tImpurity\t1H\t1H\nCDCl3\tEthyl acetate\t2.05\t4.12\nCDCl3\tAcetone\t2.17\t', 'Mine', 'mine')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Solvent', 'Impurity', '1H', '1H (2)']);
    expect(importedPeaks(JSON.stringify([t]), 'CDCl3', '1H')).toEqual([{ name: 'Ethyl acetate', shift: 2.05 }, { name: 'Ethyl acetate', shift: 4.12 }, { name: 'Acetone', shift: 2.17 }]);
  });
});

describe('numbers in reports', () => {
  const checkNmrText = (t: string) => parsePeakLists(t)[0].peaks.map((p) => p.value);
  it('Check NMR Data does not read a temperature given in both units as a proton shift', () => {
    expect(checkNmrText('1H NMR (400 MHz, CDCl3) (δ 20 (293 K)): 7.26 (s, 1H)')).toEqual([7.26]);
    // (a shift with the temperature it was measured at is one)
    expect(checkNmrText('1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H), 6.95 (280 K)')).toEqual([7.26, 6.95]);
  });
  it('a four-part ratio in a table cell is read whole however its colons are spaced', () => {
    expect(rowFields({ dr: '70 : 20:5 : 5' }).dr).toBe('70:20:5:5');
    expect(rowFields({ dr: '90 : 5:5' }).dr).toBe('90:5:5');
  });
});

describe('text typed in the Live Preview', () => {
  it('does not repeat the pages left out before it', () => {
    const t = { ...newDocument(), runs: [{ text: 'Ethanol' }], paras: [{ leftOut: { pages: 3, heads: [] } }] } as unknown as DocText;
    expect(insertText(t, 7, '\nmore\nand more').paras.map((x) => x.leftOut?.pages)).toEqual([3, undefined, undefined]);
  });
});

describe('the Live Preview of a project in the browser', () => {
  it('reads each spectrum once while its file stays the same', async () => {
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
    expect(first).toBeGreaterThan(0);
    expect(await preview()).toBe(0);
    // (changed, even to one of the same size, it is read again)
    f.files.set(spectrum, pdf());
    expect(await preview()).toBe(first);
  }, 60_000);
});
