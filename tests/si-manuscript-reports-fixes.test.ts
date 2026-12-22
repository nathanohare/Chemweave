// @vitest-environment jsdom
// Manuscript Check, instrument reports, Word snapshots and the Trash: forms that were skipped or
// misread. The compounds are placeholders; numbers only have to be read as they stand.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { annotateText, columnBlocks, findTables, headerField, reactionPart, sentenceRecords, tableRecords, type Line } from '../src/si/ms-parse';
import { readFile, wordTable } from '../src/si/ms-read';
import { addManuscriptFile, cachedSources, eeValue, forget, readAll, sameEe, MANUSCRIPT_DIR } from '../src/si/ms-check';
import { chooseMatch, readTableText, splitRows } from '../src/si/ms-reports';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { SnapshotKeeper, setSnapshotFolder } from '../src/si/snapshot-docx';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
afterEach(() => { vi.useRealTimers(); });
const smiles = async (mb: string): Promise<string | null> => { const m = RDKit.get_mol(mb); try { return m?.is_valid() ? m.get_smiles() : null; } finally { m?.delete(); } };
const utf8 = (t: string): Uint8Array => new TextEncoder().encode(t);

describe('Manuscript Check: tables', () => {
  it('reads an ee column headed "% ee"', () => {
    for (const t of ['% ee', '%ee', '(%) ee', '% eeb']) expect(headerField(t), t).toBe('ee');
    const table = wordTable([['Entry', 'Product', 'Yield (%)', '% ee'], ['1', '3a', '92', '95']])!;
    expect(tableRecords(table)[0]).toMatchObject({ ids: ['3a'], ee: '95' });
  });

  it('an ee keeps its minus and its decimal comma', () => {
    const ee = (cell: string): string => String(tableRecords(wordTable([['Entry', 'Product', 'Yield (%)', '% ee'], ['1', '3a', '92,5', cell]])!)[0].ee);
    expect(['−95', '-95', '+95', '95,6', '95.6', '>99', '95'].map(ee)).toEqual(['−95', '−95', '95', '95.6', '95.6', '>99', '95']);
    const same = (a: string, b: string): boolean => sameEe(eeValue(a)!, eeValue(b)!);
    expect([same(ee('−95'), '95% ee'), same(ee('95,6'), '95% ee'), same(ee('95,6'), '95.6% ee'), same(ee('+95'), '95% ee'), same(ee('−95'), '-95% ee')]).toEqual([false, false, true, true, true]);
    expect(tableRecords(wordTable([['Entry', 'Product', 'Yield (%)', '% ee'], ['1', '3a', '92,5', '95']])!)[0].yield).toBe('92.5');
  });

  const halves = [['Entry', 'Product', 'Yield (%)', 'Entry', 'Product', 'Yield (%)'], ['1', '3a', '92', '5', '3e', '81'], ['2', '3b', '88', '', '', '']];
  it('reads both halves of a Word table set side by side', () => {
    expect(tableRecords(wordTable(halves)!).map((r) => [r.ids[0], r.yield])).toEqual([['3a', '92'], ['3b', '88'], ['3e', '81']]);
  });
  it('reads both halves of a PDF table set side by side', () => {
    const lines = halves.flatMap((row, i) => row.flatMap((text, k): Line[] => (text ? [{ text, bbox: [60 + 70 * k, 100 + 15 * i, 60 + 70 * k + 5 * text.length, 110 + 15 * i], size: 10 } as unknown as Line] : [])));
    const [table] = findTables(lines);
    expect(tableRecords(table).map((r) => [r.ids[0], r.yield]).sort()).toEqual([['3a', '92'], ['3b', '88'], ['3e', '81']]);
  });
  it('columns that only share a title are one table', () => {
    expect(columnBlocks(['Entry', 'Product', 'Yield (%)', 'Yield (%)'])).toEqual([[0, 1, 2, 3]]);
    expect(columnBlocks(['Entry', 'Yield', 'Entry', 'ee'])).toEqual([[0, 1, 2, 3]]);
    expect(columnBlocks(['', '', ''])).toEqual([[0, 1, 2]]);
    expect(columnBlocks(['Aryl', 'Amine', 'Product', 'Yield (%)'])).toEqual([[0, 1, 2, 3]]);
  });
  it('halves with a footnote letter, a column fewer or a column before them are still halves', () => {
    const E = ['Entry', 'Product', 'Yield (%)'];
    expect(columnBlocks(['Entry', 'Product', 'Yield (%)a', 'Entry', 'Product', 'Yield (%)b'])).toEqual([[0, 1, 2], [3, 4, 5]]);
    expect(columnBlocks([...E, 'ee (%)', ...E])).toEqual([[0, 1, 2, 3], [4, 5, 6]]);
    expect(columnBlocks(['Cmpd', ...E, ...E])).toEqual([[0, 1, 2, 3], [4, 5, 6]]);
  });
});

describe('Manuscript Check: a table in halves', () => {
  it('a half starts with the columns that come before its product in every half', () => {
    const half = ['Yield (%)', 'Product', 'ee (%)'];
    expect(columnBlocks([...half, ...half])).toEqual([[0, 1, 2], [3, 4, 5]]);
    expect(columnBlocks(['Substrate', 'Product', 'Yield', 'Substrate', 'Product', 'Yield'])).toEqual([[0, 1, 2], [3, 4, 5]]);
    const recs = tableRecords(wordTable([[...half, ...half], ['92', '3a', '95', '81', '3b', '90']])!);
    expect(recs.map((r) => [r.ids, r.yield, r.ee])).toEqual([[['3a'], '92', '95'], [['3b'], '81', '90']]);
    // (a second product of the same reaction, with its own yield)
    const two = tableRecords(wordTable([['Entry', 'Substrate', 'Product', 'Yield', 'Product', 'Yield'], ['1', '1a', '3a', '81', '4a', '12']])!);
    expect(two.map((r) => [r.ids[0], r.yield])).toEqual([['3a', '81'], ['4a', '12']]);
  });
});

describe('Manuscript Check: text', () => {
  it('a reaction in dried glassware, or cooled before a reagent is added, is no work-up', () => {
    const reaction = ['To an oven-dried vial was added the ketone, catalyst (10 mol %) and toluene.', 'A flame-dried 25 mL flask was charged with the ketone (1.0 equiv).', 'The solution was cooled to −78 °C and n-BuLi (1.5 equiv) was added.',
      'The flask was dried in an oven and charged with ketone (1.0 equiv).', 'A dried 50 mL three-necked flask was charged with ketone (1.0 equiv).', 'Dried THF (2 mL) was added and the mixture stirred at 60 °C for 3 h.',
      'To an ice-cooled solution of the amine in CH2Cl2 was added acetyl chloride dropwise.', 'The solution was cooled in an ice bath and benzoyl chloride was added dropwise.',
      'The solution was cooled to −78 °C (dry ice/acetone) and n-BuLi (2.5 M in hexanes, 0.44 mL) was added.', 'The solution was cooled to 0 °C and HCl in dioxane (4 M, 2 mL) was added.'];
    for (const s of reaction) expect(reactionPart(s), s).not.toBe('');
    for (const s of ['The organic layer was dried over MgSO4.', 'The mixture was cooled to room temperature.', 'The mixture was cooled to 0 °C and water (10 mL) was added.', 'The flask was dried and the residue was washed with brine.',
      'The mixture was cooled to room temperature and CH2Cl2 (10 mL) was added.', 'After cooling to rt, MeOH (5 mL) was added.', 'The mixture was cooled to 0 °C and treated with NaOH (1 M, 5 mL).',
      'After cooling to room temperature, trimethoxybenzene (0.1 mmol) was added as internal standard.', 'The product was vacuum-dried at 60 °C for 24 h.', 'The crystals were oven-dried at 60 °C for 12 h.']) expect(reactionPart(s), s).toBe('');
  });

  it('a purity is not noted as the yield', () => {
    expect(sentenceRecords('Compound 3a was 98% pure.')).toEqual([]);
    expect(sentenceRecords('Compound 3a was obtained in 98% yield.')[0]).toMatchObject({ ids: ['3a'], yield: '98' });
    for (const t of ['The yield of 3a was 85%.', 'Compound 3a was obtained in 85% overall yield.']) expect(sentenceRecords(t)[0], t).toMatchObject({ ids: ['3a'], yield: '85' });
    expect(sentenceRecords('Compound 3a had 98% HPLC purity.')).toEqual([]);
  });

  it('a yield beside a purity is kept', () => {
    for (const t of ['Compound 3a: 85% overall yield, 98% pure.', 'The yield of 3a was 85% (98% pure).']) expect(sentenceRecords(t)[0], t).toMatchObject({ ids: ['3a'], yield: '85' });
    expect(sentenceRecords('The yield of 3a, analyzed at 98% HPLC purity, was not noted.').filter((r) => 'yield' in r)).toEqual([]);
    expect(annotateText('3a, 98% HPLC purity, 85%')).toMatchObject({ ids: ['3a'], yield: '85' });
  });
  it('a quench with its amount is work-up, a bath’s solvent is none of the reaction’s', () => {
    expect(reactionPart('The mixture was cooled to 0 °C and aqueous NH4Cl (5 mmol) was added.')).toBe('');
    expect(reactionPart('The solution was cooled to 0 °C and HCl (4 M in dioxane, 2 mL) was added.')).toContain('dioxane');
    expect(reactionPart('The solution was cooled to −78 °C (dry ice/acetone) and n-BuLi (1.5 equiv) was added.')).not.toContain('acetone');
  });

  it('a label that is also a number of its ratio is kept', () => {
    expect(annotateText('(5 examples), 85%, 95:5 er').ids).toEqual([]);
    expect(annotateText('3, 1 equiv, 85%, 10:1 dr').ids).toEqual(['3']);
    expect(annotateText('1, 85%, 10:1 dr')).toMatchObject({ ids: ['1'], dr: '10:1' });
    expect(annotateText('5, 72%, 5:1 dr').ids).toEqual(['5']);
    // (a number only in the values is no label)
    expect(annotateText('85%, 95:5 er').ids).toEqual([]);
    expect(annotateText('92%, 95:5 er (5 examples)').ids).toEqual([]);
    expect(annotateText('3a, 92%, 20:1 dr, 1 equiv').ids).toEqual(['3a']);
  });
});

describe('Manuscript Check: files', () => {
  const CDXML = `<CDXML><page id="1"><fragment id="2"><n id="3" p="100 100"/><n id="4" p="114.4 100"/><n id="5" p="121.6 112.5" Element="8" NumHydrogens="1"/><b id="6" B="3" E="4"/><b id="7" B="4" E="5"/></fragment><t id="8" p="100 140" BoundingBox="100 130 135 142"><s>1a, 85%</s></t></page></CDXML>`;
  it('reads a .cdx file as the .cdxml it holds', async () => {
    const cdxml = await readFile('scheme.cdxml', utf8(CDXML), { smiles });
    const cdx = await readFile('scheme.cdx', cdxmlToCdx(CDXML), { smiles });
    expect(cdx.error).toBe('');
    expect(cdx.records.map((r) => [r.ids, r.yield, r.smiles])).toEqual(cdxml.records.map((r) => [r.ids, r.yield, r.smiles]));
    expect(cdx.records).toHaveLength(1);
    // (each kind with the other's extension)
    expect((await readFile('text.cdx', utf8(CDXML), { smiles })).records).toHaveLength(1);
    expect((await readFile('binary.cdxml', cdxmlToCdx(CDXML), { smiles })).records).toHaveLength(1);
    expect((await readFile('bad.cdx', utf8('not a drawing'))).error).toContain('could not be read');
  });

  it('puts a label’s line breaks where they are, with letters of more than one byte before them', async () => {
    const xml = (starts: string, text = '(±)-1a 85%'): Uint8Array => utf8(CDXML.replace('<s>1a, 85%</s>', `<s>${text}</s>`).replace('BoundingBox=', `LineStarts="${starts}" BoundingBox=`));
    // ("(±)-1a " is 8 bytes, 7 characters; the last is the text's length)
    for (const starts of ['8 11', '7 10']) {
      const r = (await readFile('scheme.cdxml', xml(starts), { smiles })).records[0];
      expect([r.id, r.yield], starts).toEqual(['(±)-1a', '85']);
    }
  });
  it('a damaged .cdx whose text runs go back reads its text once', () => {
    const runs = Array.from({ length: 40 }, (_, i) => `<s font="${i + 3}" size="10">word </s>`).join('');
    const cdx = cdxmlToCdx(CDXML.replace('<s>1a, 85%</s>', runs));
    const v = new DataView(cdx.buffer, cdx.byteOffset, cdx.byteLength);
    // (the run list: its count, then ten bytes for each run, the first two its start)
    const at = [...cdx.keys()].find((i) => i + 402 < cdx.length && v.getUint16(i, true) === 40 && Array.from({ length: 40 }, (_, k) => v.getUint16(i + 2 + k * 10, true)).every((x, k) => x === k * 5))!;
    expect(at).toBeGreaterThan(0);
    for (let k = 0; k < 40; k++) v.setUint16(at + 2 + k * 10, k % 2 ? 200 : 0, true);
    const words = [...cdxToCdxml(cdx).matchAll(/word/g)].length;
    expect(words).toBe(40);
  });
  it('a file added that can’t be opened is said so without a full check', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    await addManuscriptFile(p, 'scheme.cdxml', utf8(CDXML));
    await readAll(p, { smiles });
    await addManuscriptFile(p, 'paper.pdf', utf8('%PDF-1.4'));
    const read = p.folder.readBytes.bind(p.folder);
    vi.spyOn(p.folder, 'readBytes').mockImplementation(async (path: string) => { if (path.endsWith('paper.pdf')) throw new Error('offline'); return read(path); });
    expect((await cachedSources(p))!.map((x) => x.file).sort()).toEqual(['paper.pdf', 'scheme.cdxml']);
  });

  it('a file that still can’t be opened is said so after the project is opened again', async () => {
    const f = new MemoryFolder('P');
    const p = await SiProject.create(f, 'P');
    await addManuscriptFile(p, 'scheme.cdxml', utf8(CDXML));
    await addManuscriptFile(p, 'paper.pdf', utf8('%PDF-1.4'));
    // (an online-only file while offline: listed, but it can't be read)
    const read = f.readBytes.bind(f);
    vi.spyOn(f, 'readBytes').mockImplementation(async (path: string) => { if (path.endsWith('paper.pdf')) throw new Error('offline'); return read(path); });
    const said = (sources: { file: string; error: string }[] | null): string => sources?.find((s) => s.file === 'paper.pdf')?.error ?? 'not said';
    expect(said(await readAll(p, { smiles }))).toContain('could not be opened just now');
    expect(f.files.has(`${MANUSCRIPT_DIR}/check.json`)).toBe(true);
    forget(p);
    expect(said(await cachedSources(p))).toContain('could not be opened just now');
    forget(p);
    expect(said(await readAll(p, { smiles }))).toContain('could not be opened just now');
  });
});

describe('Mass spectrometry reports', () => {
  it('reads a CSV of name,value lines, and a value right after a colon', () => {
    // (no source needed: made-up readings that only have to be read as they stand)
    expect(readTableText('Compound,1a\nFormula,C8H8O2\nFound m/z,137.0599\n').mz).toEqual([137.0599]);
    expect(readTableText('Compound: 1a\nFound m/z:137.0599\n').mz).toEqual([137.0599]);
    const both = readTableText('Compound,1a\nCalculated m/z,137.0597\nFound [M+H]+,137.0599\n');
    expect([both.calculated, both.mz]).toEqual([[137.0597], [137.0599]]);
    // (no source needed: a decimal comma, and numbers that are no masses)
    expect(readTableText('Compound;1a\nFound m/z;137,0599\nFormula;C8H8O2\n').mz).toEqual([137.0599]);
    expect(readTableText('Capillary Temperature:275.000\nFound m/z:137.0599\n').mz).toEqual([137.0599]);
    // (a mass's own name right before it; a number over 1000 with its thousands set off; a negative ion)
    expect(readTableText('Found m/z:137.0599, Area:137.0597\n').mz).toEqual([137.0599]);
    expect(readTableText('Compound,1a\nFound m/z,"1,137.0590"\nFormula,C8H8O2\n').mz).toEqual([1137.059]);
    expect(readTableText('Compound;1a\nFound m/z;1.137,0590\nCalculated m/z;1.137,0597\nFormula;C8H8O2\n').mz).toEqual([1137.059]);
    for (const minus of ['−', '⁻', '-']) expect(readTableText(`Compound: 1a\nFound [M-H]${minus}:135.0443\n`).mz, minus).toEqual([135.0443]);
    expect(readTableText('Sample,Area\nfoo,245.3456\nbar,300.1234\n').mz).toEqual([]);
  });
  // [M+H]+ of methyl benzoate, C8H9O2+, 137.0597 (PubChem CID 7150: monoisotopic mass 136.0524, plus a proton's 1.0073)
  const pairs: [calc: string, found: string][] = [
    ['Theory', 'Exp.'], ['THEORY', 'EXP.'], ['Theoretical', 'Experimental'], ['Calc', 'Exp'], ['Calcd. mass', 'Exp. mass'], ['Calc. m/z', 'Exp. m/z'], ['m/z (calc.)', 'm/z (exp.)'],
    ['m/z (theory)', 'm/z (found)'], ['Predicted m/z', 'Observed m/z'], ['Expected', 'Found'], ['Exact Mass', 'Accurate Mass'], ['Calculated', 'Meas.'], ['Target Mass', 'Measured Mass'], ['Theo. m/z', 'm/z'], ['Calcd', 'Obsd'],
  ];
  const numbers = ['', 'Exp.', 'Exp', 'EXP', 'Exp. No.', 'Exp #', 'Expt.', 'Experiment', 'Entry', 'No.', '#', 'Obs. No.', 'Sample No.', 'Target ID', 'Run', 'Compound'];
  const table = (sep: string, ...rows: string[][]) => `${rows.map((r) => r.filter((_c, i) => rows[0][i]).join(sep)).join('\n')}\n`;
  it.each(numbers)('a table with a number column "%s" gives its masses, whatever they are named', (n) => {
    for (const sep of [',', '\t', '   ']) {
      for (const [calc, found] of pairs) {
        // (no source needed: made-up readings and a made-up second mass)
        const d = readTableText(table(sep, [n, calc, found, 'Intensity'], ['1', '137.0597', '137.0600', '100'], ['2', '138.0631', '138.0628', '20']));
        expect([d.mz, d.calculated], `${n} | ${calc} | ${found} |${sep}|`).toEqual([[137.06, 138.0628], [137.0597, 138.0631]]);
      }
      for (const name of ['m/z', 'Mass', 'm/z (found)', 'Found m/z', 'Observed', 'Exp. m/z']) {
        // (no source needed: made-up readings)
        const d = readTableText(table(sep, [n, name, 'Intensity'], ['1', '137.0600', '100'], ['2', '138.0628', '20']));
        expect([d.mz, d.calculated], `${n} | ${name} |${sep}|`).toEqual([[137.06, 138.0628], []]);
      }
    }
  });
  it('a column of other values is no mass, though its name says observed, theoretical or target', () => {
    for (const n of ['Obs.', 'Target', 'Observed RT', 'Theoretical yield', 'Exp. date']) {
      // (no source needed: made-up readings)
      const d = readTableText(`${n},m/z,Intensity\n1,137.0600,100\n2,138.0628,20\n`);
      expect([d.mz, d.calculated], n).toEqual([[137.06, 138.0628], []]);
    }
    // (a peak list with whole masses, and one with no m/z column named)
    expect(readTableText('Exp.,m/z,Intensity\n1,137,100\n2,138,20\n').mz).toEqual([137, 138]);
    expect(readTableText('Exp.,Yield\n1,85\n2,90\n').mz).toEqual([]);
    // (exact masses under "Exp." beside a column named only "m/z" are the measured ones)
    expect(readTableText('m/z,Exp.\n137.0597,137.0600\n').mz).toEqual([137.06]);
  });
  it('a mass named theory or predicted is calculated, one named exp. is found', () => {
    // [M+H]+ of methyl benzoate, C8H8O2, 136.05243 (PubChem CID 7150) + 1.00728 = 137.0597; the readings are made up
    const both = readTableText('Compound,1a\nm/z (theory),137.0597\nm/z (exp.),137.0600\n');
    expect([both.calculated, both.mz]).toEqual([[137.0597], [137.06]]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(chooseMatch([both], [{ mz: 137.0597, mono: true } as any], 5)).toMatchObject({ mz: 137.06, measured: true });
    // (the same mass, PubChem CID 7150)
    for (const name of ['Predicted m/z', 'm/z (theory)', 'Theory', 'm/z (predicted)']) expect(readTableText(`Compound,1a\n${name},137.0597\n`).mz, name).toEqual([]);
    expect(readTableText('m/z (theory),m/z (exp.),ppm\n137.0597,137.0600,2.2\n').mz).toEqual([137.06]);
  });
  it('a quoted m/z over 1000 is read beside another mass', () => {
    // (no source needed: made-up readings that only have to be read as they stand)
    expect(readTableText('Compound,1a\nFound m/z,"1,137.0590"\nFragment m/z,321.1234\n').mz.sort()).toEqual([1137.059, 321.1234]);
  });
  it('a quoted cell with a comma is one cell', () => {
    // (no source needed: made-up readings that only have to be read as they stand)
    expect(splitRows('a\tb\tc\nx\t"p\tq" \t1\ny\tr\t2\n')[0][1]).toEqual(['x', 'p\tq', '1']);
    const csv = 'Compound,Found m/z,Intensity\n"benzoic acid, methyl ester",137.0597,1200\n"5"" tube",138.1000,900\n5" tube,139.1000,800\n';
    expect(splitRows(csv)[0].map((r) => r[0])).toEqual(['Compound', 'benzoic acid, methyl ester', '5" tube', '5" tube']);
    expect(readTableText(csv).mz).toEqual([137.0597, 138.1, 139.1]);
  });
});

describe('SI projects that share a folder', () => {
  it('a snapshot left behind is made again for its own project, whichever opens first', async () => {
    const beside = new MemoryFolder('Projects');
    const open = async (name: string): Promise<SiProject> => {
      const p = await SiProject.create(new MemoryFolder(name), name);
      p.file = `Projects/${name}.chemsi`;
      setSnapshotFolder(p, beside);
      await beside.writeBytes(`${name} (Snapshot).docx`, new Uint8Array([1]));
      return p;
    };
    const keeper = new SnapshotKeeper({ compileHost: () => { throw new Error('not compiled here'); }, docx: async () => { throw new Error('not made here'); }, saved: async () => {}, flash: () => {} } as unknown as ConstructorParameters<typeof SnapshotKeeper>[0], 1000);
    vi.useFakeTimers();
    const a = await open('A');
    keeper.changed(a);
    await keeper.closing(a, false);
    const b = await open('B'), again = await open('A');
    await keeper.opened(b);
    await keeper.opened(again);
    expect([keeper.isChanged(b), keeper.isChanged(again)]).toEqual([false, true]);
  });
});

describe('the Trash: a compound whose scheme page is gone', () => {
  it('goes to the end of its section, and the message says why', async () => {
    const p = await SiProject.create(new MemoryFolder('P'), 'P');
    const s = await p.addSection('data', 'Compounds');
    await p.addCompound(s.id, undefined, 'first');
    await p.addCompound(s.id, undefined, 'second');
    const k = await p.addScheme(s.id, 2, 'Route');
    const c = await p.addSchemeCompound(k, 0, 'ketone');
    await p.deleteCompound(c.id);
    await p.deleteScheme(k.id);
    const entry = (await listTrash(p)).find((e) => e.kind === 'compound')!;
    expect(await restoreFromTrash(p, entry.id)).toMatch(/Its scheme page is gone, so it is at the end of the section\.$/);
    expect(p.section(s.id).items.at(-1)!.id).toBe(c.id);
  });
});
