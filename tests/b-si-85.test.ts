// @vitest-environment jsdom
//
// Small things of the SI Project's saves, comments and imports. The project is the hand-written
// fixture, and the texts and pictures are made up here.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { gaussianTheory } from '../src/chem/qm-output';
import { gaussianSolvent } from '../src/chem/qm-input';
import { estimatePka, type PkaSite } from '../src/chem/pka';
import { compoundAnchor, FLAGS_FILE, flagFileJson, parseFlagFile } from '../src/si/flag-threads';
import { MemoryFolder } from '../src/si/folder';
import type { Json } from '../src/si/project';
import { findId, typeFromText } from '../src/si/si-import-spectra';
import { readSiDocx } from '../src/si/si-import-read';
import { twoD } from '../src/si/spectrum-2d';
import { mergeTables } from '../src/si/table-merge';
import { deleteColumn, insertColumn, squareUp, tableIds } from '../src/si/tables';
import { IDS_KEY } from '../src/si/ids';
import { SiRichBox } from '../src/ui/si-rich';
import { SiTableEditor } from '../src/ui/si-table';
import { browserParts, inside } from './c-si-helpers';
import './doc-mode-harness';
import { decode, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.restoreAllMocks(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const sites = (smiles: string): PkaSite[] => { const m = RDKit.get_mol(smiles); try { return estimatePka(m.get_json()); } finally { m.delete(); } };

type Table = Json & { rows: { text: string }[][] };
const table = (rows: string[][], head = 1): Table => { const t = { header_rows: head, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center') } as unknown as Table; squareUp(t); tableIds(t); return t; };
/** Both changed, the file by a program that knows nothing of the rows' IDs. */
const both = (base: Table, mine: (t: Table) => void, theirs: (t: Table) => void, room?: number) => {
  const a = structuredClone(base), b = structuredClone(base);
  mine(a); theirs(b); delete b[IDS_KEY]; squareUp(a); squareUp(b);
  return room === undefined ? mergeTables(base, a, b) : mergeTables(base, a, b, room);
};

describe('a table that another program changed too', () => {
  const ROWS = [['Toluene', '81', 'a'], ['Benzene', '74', 'b'], ['Anisole', '92', 'c']];
  it('does not say that the columns are in another order when one was only added or deleted here', () => {
    const edit = (t: Table): void => { t.rows[0][1].text = '85'; };
    expect(both(table(ROWS, 0), (t) => insertColumn(t, 0), edit).below).toEqual(['shifted']);
    expect(both(table(ROWS, 0), (t) => deleteColumn(t, 0), edit).below).toEqual(['shifted']);
  });
  it('says that the file’s table has other columns when only its changed rows are added', () => {
    const long = [['A', 'B'], ...Array.from({ length: 9 }, (_, i) => [`r${i}`, `${i}`])];
    const got = both(table(long), (t) => { t.rows[1][1].text = 'mine'; }, (t) => { for (const r of t.rows) r.push({ text: '' }); t.rows[2][1].text = 'theirs'; }, 45);
    expect([got.below, got.replaced]).toEqual([['part', 'count'], []]);
    // (not when the same was done here: they line up)
    expect(both(table(ROWS, 0), (t) => insertColumn(t, 0), (t) => { insertColumn(t, 0); t.rows[0][2].text = '85'; }).below).toBeUndefined();
  });
  it('lists what was kept with “and” before the last', () => {
    const e = new SiTableEditor({ flash: (m: string) => said.push(m) } as never, 't-1', 'Table S1'), said: string[] = [];
    inside(e).tell({ replaced: ['“1”', '“2”', '“3”'], isBoth: false });
    inside(e).tell({ replaced: ['1', '2', '3', '4', '5', '6', '7'], isBoth: false });
    expect(said).toEqual(['This table was also changed in the project’s folder. What you entered was kept in place of “1”, “2” and “3”.', 'This table was also changed in the project’s folder. What you entered was kept in place of 1, 2, 3, 4, 5 and 2 more.']);
  });
});

describe('comments in the project’s file', () => {
  it('keep what another program or a newer version wrote with them', () => {
    const file = {
      version: 1,
      threads: { 'c:x/rf': { replies: [], pinned: true }, 'c:x/yield': { replies: [{ text: 'Measured again', by: 'A', at: '1', color: 'red' }], pinned: true, resolved: { by: 'B', at: '2', why: 'done', flag: { comment: 'Check', by: 'C', at: '0', level: 2 } } } },
      notes: { 's:s1/f1': { comment: 'Shorten', by: 'D', at: '3', level: 1 } },
    };
    expect(JSON.parse(flagFileJson(parseFlagFile(JSON.stringify(file))!))).toEqual(file);
  });
  it('keep it when a compound’s comment is written again', async () => {
    const { p } = await openProject(), c = p.compounds[0];
    await p.setFlag(c, 'yield', true, 'Check the mass');
    (c.data.flags as Record<string, Json>).yield.level = 2;
    await p.setFlag(c, 'yield', true, 'Check the mass again');
    expect((c.data.flags as Record<string, Json>).yield).toMatchObject({ comment: 'Check the mass again', level: 2 });
  });
  it('keep it when a compound’s comment is resolved and reopened', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], a = compoundAnchor(c.id, 'yield'), path = `${c.folder}/compound.json`;
    await p.setFlag(c, 'yield', true, 'Check the mass');
    (c.data.flags as Record<string, Json>).yield.level = 2;
    await p.saveCompound(c);
    await p.resolveFlag(a, true);
    expect(JSON.parse(decode(f, FLAGS_FILE)).threads[a].resolved.flag.level).toBe(2);
    await p.resolveFlag(a, false);
    expect(JSON.parse(decode(f, path)).flags.yield).toMatchObject({ comment: 'Check the mass', level: 2 });
  });
});

describe('a stored file or HRMS report that another program replaced meanwhile', () => {
  for (const [name, dir, add] of [['file', 'private', 'addPrivateFile'], ['report', 'hrms', 'addHrmsReport']] as const) it(`stays when its list can’t be saved (${name})`, async () => {
    const { p } = await openProject(), c = p.compounds[0], path = `${c.folder}/${dir}/notes.txt`;
    const folder = p.folder as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>, real = folder.writeText;
    const full = vi.spyOn(folder, 'writeText').mockImplementation(async (...a) => {
      if (!String(a[0]).endsWith('compound.json')) return real.apply(folder, a);
      await p.folder.writeBytes(path, new Uint8Array([7, 7]));
      throw new Error('The disk is full.');
    });
    await expect(p[add](c, 'notes.txt', new Uint8Array([1]))).rejects.toThrow('The disk is full.');
    full.mockRestore();
    expect(await p.folder.readBytes(path)).toEqual(new Uint8Array([7, 7]));
  });
});

it('a figure pasted into a text does not take the cursor from the box that is typed in by then', async () => {
  const { p } = await openProject(), mode = makeMode();
  show(mode, tabOf(p));
  await tick(40);
  const s = p.sections.find((x) => x.type === 'custom') ?? p.sections[0], other = document.createElement('input');
  const into = (): SiRichBox => { const b = new SiRichBox('Words.', { label: (r) => r, changed: () => {} }, true); document.body.append(b.el, other); b.el.tabIndex = 0; b.el.focus(); return b; };
  // ('saving': pressed elsewhere only while the figure is saved)
  let leaves: unknown = false;
  inside(mode).savePasted = async () => { if (leaves === 'saving') { other.dispatchEvent(new Event('pointerdown', { bubbles: true })); other.focus(); } };
  for (leaves of [false, true, 'saving']) {
    const b = into();
    inside(mode).focusTable = '';
    inside(mode).clipboard = async () => { if (leaves === true) other.focus(); return { kind: 'picture', mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) }; };
    await inside(mode).pasteFigure(s, new Event('paste'), () => '', new Set(), b);
    expect(Boolean(inside(mode).focusTable), `left: ${leaves}`).toBe(!leaves);
  }
});

describe('spectra of an imported SI', () => {
  it('has a 1-D NOESY with a decoupled nucleus in braces as 1-D', () => {
    expect([twoD('1D 19F{1H} NOESY'), twoD('3a_1D_1H{19F}_NOESY'), twoD('2D 19F{1H} NOESY'), twoD('19F{1H} NOESY')]).toEqual([false, false, true, true]);
    expect(typeFromText('1D 19F{1H} NOESY')).toBe('19F');
  });
  it('knows a nucleus with a small “nmr” after it', () => {
    expect([typeFromText('1H nmr of 3a'), typeFromText('13C{1H} nmr (126 MHz)'), typeFromText('31P Nmr')]).toEqual(['1H', '13C', '31P']);
  });
  it('does not take a word before a small “nmr” for a nucleus', () => {
    expect([typeFromText('Table 2 No nmr data'), typeFromText('Scheme 3 In nmr tube')]).toEqual(['', '']);
  });
  it('does not take the spectrometer’s frequency for a compound’s number', () => {
    expect(findId('1H NMR (400 MHz, CDCl3) of 4', ['4', '400'])).toBe('4');
    expect(findId('126 MHz 13C NMR', ['126'])).toBe('');
    expect(findId('1H NMR (400.13 MHz, CDCl3) of 4', ['4', '400'])).toBe('4');
    expect(findId('13C NMR (100/101 MHz, 298 K) of 4', ['4', '100', '101', '298'])).toBe('4');
    expect(findId('Compound 400, 400 MHz', ['400'])).toBe('400');
  });
  it('does not take a third frequency or any temperature for a compound’s number', () => {
    expect(findId('NMR (400/101/376 MHz, 298.15 K) of 4', ['4', '101', '298', '376', '400'])).toBe('4');
    expect(findId('1H NMR (25 °C, CDCl3) of 4', ['4', '25'])).toBe('4');
    expect(findId('EPR (77 K) of 4', ['4', '77'])).toBe('4');
    expect([findId('25 K-salt', ['25']), findId('Compound 25, 25 °C', ['25'])]).toEqual(['25', '25']);
  });
  it('finds a compound’s number run on to scandium-45, copper-65 or cesium-133', () => {
    // (Source of the NMR nuclei: IUPAC Recommendations 2001, Pure Appl. Chem. 73, 1795)
    expect([findId('345Sc NMR', ['3']), findId('365Cu NMR', ['3']), findId('2133Cs NMR', ['2'])]).toEqual(['3', '3', '2']);
  });
  it('finds a picture whose name has a space, written %20 in the document', () => {
    const png = new Uint8Array(33); png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 10, 0, 0, 0, 10, 8, 2]);
    const doc = (target: string, part: string) => readSiDocx('si.docx', zipSync({
      'word/document.xml': strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:drawing><a:blip r:embed="r1"/></w:drawing></w:r></w:p></w:body></w:document>'),
      'word/_rels/document.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="image" Target="${target}"/></Relationships>`),
      [part]: png,
    })).paras.flatMap((x) => x.objects).filter((o) => o.picture).length;
    expect(doc('media/image1.png', 'word/media/image1.png')).toBe(1);
    expect(doc('media/image%201.png', 'word/media/image 1.png')).toBe(1);
    expect(doc('media/100%.png', 'word/media/100%.png')).toBe(1);
    expect(doc('media/Image1.PNG', 'word/media/image1.png')).toBe(1);
  });
});

it('a trifluorotoluene solvent keeps its whole name', () => {
  // (Source: Gaussian's own names, https://gaussian.com/scrf/, Solvents)
  expect(gaussianTheory('#p opt b3lyp/6-31g(d) scrf=(smd,solvent=a,a,a-TriFluoroToluene)')).toBe('B3LYP/6-31G(d), SMD(PhCF₃)');
  expect(gaussianTheory('#p opt b3lyp/6-31g(d) scrf=(smd,solvent="a,a,a-TriFluoroToluene")')).toBe('B3LYP/6-31G(d), SMD(PhCF₃)');
  expect(gaussianSolvent('PhCF3')).toBe('a,a,a-TriFluoroToluene');
});

describe('pKa estimates', () => {
  it('give phosphorous acid its own name and value, and hypophosphorous acid none', () => {
    // (2.0: Kolthoff, Treatise on Analytical Chemistry, Interscience, 1959, as in the Acids and Bases table)
    expect(sites('OP(=O)O')).toMatchObject([{ group: 'phosphorous acid', pka: 2 }]);
    // (published values of H3PO2 are more than one unit apart; no rule for a phosphite's ester)
    expect([sites('O[PH2]=O'), sites('CO[PH](=O)O')]).toEqual([[], []]);
    expect(sites('OP(=O)(O)O')[0].group).toBe('phosphoric acid');
  });
  it('give no base value to a nitrogen on a sulfinyl group', () => {
    // no source needed: the rules have no value for any of them (hydrazide, its S⁺–O⁻ drawing, imine, hydroxylamine, guanidine)
    for (const x of ['CS(=O)NN', 'C[S+]([O-])NN', 'CC(C)(C)S(=O)N=CC', 'CS(=O)NO', 'CS(=O)NC(=N)N']) expect(sites(x).filter((y) => y.kind === 'base'), x).toEqual([]);
    expect(sites('CNN').some((x) => x.kind === 'base')).toBe(true);
  });
});
