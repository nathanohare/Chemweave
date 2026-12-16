// SI Project mediums, coordinators batch #1169: a box's or a manuscript's old files go to the Trash
// only once what replaces them is saved; Save Snapshot keeps the hidden files a project file held;
// an HRMS report's lone "Calculated m/z" heading; an HRMS item with no adduct read by its ionization.
//
// Expected m/z worked out by hand from NIST monoisotopic masses (Atomic Weights and Isotopic
// Compositions, AME 2016: ¹²C 12, ¹H 1.00782503223, ¹⁶O 15.99491461957) and the electron and
// proton masses (CODATA 2018: e 0.000548579909065 u, p 1.007276466621 u):
//   methyl benzoate C8H8O2 (PubChem CID 7150), M = 96 + 8.0626003 + 31.9898292 = 136.0524295
//   [M]+• (EI)   136.0524295 − 0.0005486 = 136.0519
//   [M]−• (EI, negative ion)   136.0524295 + 0.0005486 = 136.0530
//   [M+H]+       136.0524295 + 1.0072765 = 137.0597
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { MemoryFolder, type FolderEntry, type SiFolder } from '../src/si/folder';
import { SiProject, valuesOf, type SiSection } from '../src/si/project';
import { listTrash } from '../src/si/trash';
import { editorData, findBox, markAsCompound, removeBox, removeStep, setBoxStructure, unlinkBox } from '../src/si/scheme-edit';
import { addManuscriptFile, MANUSCRIPT_DIR } from '../src/si/ms-check';
import { snapshotFiles } from '../src/si/snapshot';
import { JournalFolder } from '../src/si/journal';
import { ChangeCounter } from '../src/si/packed';
import { parseReportText } from '../src/si/ms-reports';
import { defaultAdduct, hrmsAdduct } from '../src/si/fields';
import { molFacts } from '../src/si/chem';
import { compoundHrms, printedIonLabel } from '../src/si/checks';
import { hrmsSentence } from '../src/si/blocks';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

/** A folder in memory whose writes to the paths `fail` picks are refused (as a file open in another program). */
class FailingFolder extends MemoryFolder {
  fail: ((rel: string) => boolean) | null = null;
  async writeText(rel: string, text: string): Promise<void> { if (this.fail?.(rel)) throw new Error(`could not write ${rel}`); return super.writeText(rel, text); }
  async writeBytes(rel: string, b: Uint8Array): Promise<void> { if (this.fail?.(rel)) throw new Error(`could not write ${rel}`); return super.writeBytes(rel, b); }
}

// (a two-carbon chain as a molfile: no chemistry is checked here)
const MOL = '\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0\nM  END';

async function project(): Promise<[SiProject, SiSection, FailingFolder]> {
  const f = new FailingFolder('P');
  const p = await SiProject.create(f, 'P');
  const s = await p.addSection('data', 'Products');
  return [p, s, f];
}

/** A scheme page whose product box was drawn, then marked as a compound: the box's own structure file is hidden while it shows the compound. */
async function markedBox(p: SiProject, s: SiSection) {
  const k = await p.addScheme(s.id);
  const box = editorData(k).steps[0].products[0];
  await setBoxStructure(p, k, String(box.id), MOL);
  const own = `${k.folder}/${String(findBox(k, String(box.id))!.box.structure)}`;
  const c = (await markAsCompound(p, k, String(box.id)))!;
  return { k, id: String(box.id), own, c };
}

describe("a box's own files from before go to the Trash only once the change is saved", () => {
  it('Unlink Compound that can\'t save the scheme page leaves them where they were', async () => {
    const [p, s, f] = await project();
    const { k, own } = await markedBox(p, s);
    expect(await p.folder.exists(own)).toBe(true);
    f.fail = (rel) => rel === `${k.folder}/scheme.json`;
    const id = String(editorData(k).steps[0].products[0].id);
    await expect(unlinkBox(p, k, id)).rejects.toThrow(/could not write/);
    expect(await listTrash(p)).toHaveLength(0);
    expect(await p.folder.exists(own)).toBe(true);
    // and saved, they go
    f.fail = null;
    await unlinkBox(p, k, id);
    expect(await p.folder.exists(own)).toBe(false);
    expect(await listTrash(p)).toHaveLength(1);
  });

  it('Remove Structure (and removing its step) that can\'t save the scheme page leaves the box and its files where they were', async () => {
    const [p, s, f] = await project();
    const k = await p.addScheme(s.id);
    const box = editorData(k).steps[0].products[0];
    const id = String(box.id);
    await setBoxStructure(p, k, id, MOL);
    const own = `${k.folder}/${String(findBox(k, id)!.box.structure)}`;
    f.fail = (rel) => rel === `${k.folder}/scheme.json`;
    await expect(removeBox(p, k, id)).rejects.toThrow(/could not write/);
    expect(await listTrash(p)).toHaveLength(0);
    expect(await p.folder.exists(own)).toBe(true);
    expect(findBox(k, id)).not.toBeNull();
    const step = String(editorData(k).steps[0].id);
    await expect(removeStep(p, k, step)).rejects.toThrow(/could not write/);
    expect(await listTrash(p)).toHaveLength(0);
    expect(findBox(k, id)).not.toBeNull();
    // and saved, they go
    f.fail = null;
    await removeBox(p, k, id);
    expect(findBox(k, id)).toBeNull();
    expect(await p.folder.exists(own)).toBe(false);
    expect(await listTrash(p)).toHaveLength(1);
  });

  it('moving the compound out of the scheme page, when the move can\'t be saved, leaves them where they were', async () => {
    const [p, s, f] = await project();
    const { own, c } = await markedBox(p, s);
    f.fail = (rel) => rel === `${s.folder}/section.json`;
    await expect(p.moveCompound(c.id, s.id, 0)).rejects.toThrow(/could not write/);
    expect(await listTrash(p)).toHaveLength(0);
    expect(await p.folder.exists(own)).toBe(true);
  });
});

describe('a manuscript file added again', () => {
  const bytes = (t: string) => new TextEncoder().encode(t);

  it('keeps the old one in place when the new one can\'t be written', async () => {
    const [p, , f] = await project();
    expect(await addManuscriptFile(p, 'ms.txt', bytes('first'))).toBe('ms.txt');
    f.fail = (rel) => rel.startsWith(`${MANUSCRIPT_DIR}/`);
    await expect(addManuscriptFile(p, 'ms.txt', bytes('second'), true)).rejects.toThrow(/could not write/);
    expect(new TextDecoder().decode((await p.folder.readBytes(`${MANUSCRIPT_DIR}/ms.txt`))!)).toBe('first');
    expect(await listTrash(p)).toHaveLength(0);
  });

  it('takes the old one\'s place, the old one in the Trash, with nothing left over', async () => {
    const [p, , f] = await project();
    await addManuscriptFile(p, 'ms.txt', bytes('first'));
    expect(await addManuscriptFile(p, 'ms.txt', bytes('second'), true)).toBe('ms.txt');
    expect(new TextDecoder().decode((await p.folder.readBytes(`${MANUSCRIPT_DIR}/ms.txt`))!)).toBe('second');
    expect(await listTrash(p)).toHaveLength(1);
    expect([...f.files.keys()].filter((k) => k.startsWith(`${MANUSCRIPT_DIR}/`))).toEqual([`${MANUSCRIPT_DIR}/ms.txt`]);
  });
});

describe('Save Snapshot and hidden files', () => {
  it('keeps the hidden files the project file it was opened from held (web version), and no others', async () => {
    // (the folder wrapped as the web version wraps it, src/main.ts: JournalFolder(ChangeCounter(folder in memory)))
    const f = new FailingFolder('P');
    const p = await SiProject.create(new JournalFolder(new ChangeCounter(f)), 'P');
    f.files.set('notes/.kept.txt', new Uint8Array([1]));
    f.files.set('.config/settings.txt', new Uint8Array([2]));
    f.files.set('.git/config', new Uint8Array([3]));
    f.keptHidden.add('notes/.kept.txt');
    f.keptHidden.add('.config/settings.txt');
    const got = await snapshotFiles(p);
    expect(got).toContain('notes/.kept.txt');
    expect(got).toContain('.config/settings.txt');
    expect(got).not.toContain('.git/config');
    expect(got.some((x) => x.includes('.lock'))).toBe(false);
    // (the same with the project file's name known: still the list in memory, never "keep all")
    p.file = 'P.chemsi';
    const named = await snapshotFiles(p);
    expect(named).toContain('notes/.kept.txt');
    expect(named).not.toContain('.git/config');
  });

  /** A desktop folder as entries() and readBytes() see it: name → its entries, and the files' bytes. */
  function desktop(tree: Record<string, FolderEntry[]>, bytes: Record<string, Uint8Array>, file: string | null) {
    const folder = {
      where: '/work/P',
      entries: async (rel: string, opts?: { hidden?: boolean }) => (tree[rel] ?? []).filter((e) => opts?.hidden || !e.name.startsWith('.')),
      readBytes: async (rel: string) => bytes[rel] ?? null,
    } as unknown as SiFolder;
    return { readOnly: false, file, folder } as unknown as SiProject;
  }
  const tree: Record<string, FolderEntry[]> = {
    '': [{ name: '.~hidden-kept', folder: false }, { name: '.lock', folder: false }, { name: '.venv', folder: true }, { name: 'notes', folder: true }, { name: 'project.json', folder: false }],
    notes: [{ name: '.kept.txt', folder: false }, { name: 'a.md', folder: false }],
    '.venv': [{ name: 'cfg', folder: false }],
  };

  it('keeps those a desktop working copy lists, and none from a folder of the person\'s own', async () => {
    const list = { '.~hidden-kept': new TextEncoder().encode('notes/.kept.txt\0') };
    expect(await snapshotFiles(desktop(tree, list, '/work/P.chemsi'))).toEqual(['notes/.kept.txt', 'notes/a.md', 'project.json']);
    expect(await snapshotFiles(desktop(tree, list, null))).toEqual(['notes/a.md', 'project.json']);
    // (a working copy from an earlier version, with no list, keeps every one but the app's own, as saving it does)
    expect(await snapshotFiles(desktop(tree, {}, '/work/P.chemsi'))).toEqual(['.venv/cfg', 'notes/.kept.txt', 'notes/a.md', 'project.json']);
  });

  it('makes no snapshot when a desktop working copy\'s list can\'t be read, rather than keep every hidden file', async () => {
    const p = desktop(tree, {}, '/work/P.chemsi');
    (p.folder as { readBytes: (rel: string) => Promise<Uint8Array | null> }).readBytes = async (rel) => {
      if (rel === '.~hidden-kept') throw new Error('Permission denied (os error 13)');
      return null;
    };
    await expect(snapshotFiles(p)).rejects.toThrow(/hidden files.*could not be read/);
  });
});

describe('an HRMS report read as text', () => {
  it('takes a value under a lone "Calculated m/z" heading as calculated, never as the found m/z', () => {
    // methyl benzoate [M+H]+ 137.0597 (by hand from NIST masses: see the top of the file)
    const calc = parseReportText('Sample 1\nCalculated m/z\n137.0597\n', 'PDF report');
    expect(calc.mz).toEqual([]);
    expect(calc.calculated).toEqual([137.0597]);
    // with a found value under its own heading after it (methyl benzoate [M+H]+ 137.0597, found 1.5 ppm off: no source needed: a made-up reading)
    const both = parseReportText('Calculated m/z:\n137.0597\nFound m/z:\n137.0599\n', 'PDF report');
    expect(both.calculated).toEqual([137.0597]);
    expect(both.mz).toEqual([137.0599]);
  });

  it('a lone heading takes only the numbers right under it: a peak list further down is still offered as found', () => {
    // methyl benzoate [M+H]+ 137.0597 (PubChem CID 7150; NIST masses, top of the file); the peak list's values
    // are made up (no source needed: made-up readings), 137.0601 the found [M+H]+
    const r = parseReportText('Calculated m/z\n137.0597\nRetention time 2.31 min\nBase peak 105.0335\nPeak list\n77.0386\n105.0335\n137.0601\n', 'PDF report');
    expect(r.calculated).toEqual([137.0597]);
    expect(r.mz).toContain(137.0601);
    expect(r.mz).not.toContain(137.0597);
  });

  it('reads "Calculated m/z (Da)" and "Calcd for C8H9O2" alone on a line as headings of a calculated value', () => {
    // methyl benzoate [M+H]+ 137.0597, C8H9O2+ as an ion (PubChem CID 7150; NIST masses, top of the file)
    for (const head of ['Calculated m/z (Da)', 'Calcd for C8H9O2', 'Calcd for C8H9O2+:', 'Calcd for [M+H]+ C8H9O2']) {
      const r = parseReportText(`${head}\n137.0597\n`, 'PDF report');
      expect(r.calculated, head).toEqual([137.0597]);
      expect(r.mz, head).toEqual([]);
    }
  });
});

describe('an HRMS item with no adduct', () => {
  it('is read by its ionization: EI as the radical cation, anything else as [M+H]+', () => {
    expect(defaultAdduct('EI')).toBe('[M]+•');
    expect(defaultAdduct('GC-EI')).toBe('[M]+•');
    expect(defaultAdduct('EI−')).toBe('[M]−•');
    expect(defaultAdduct('ESI')).toBe('[M+H]+');
    expect(defaultAdduct('')).toBe('[M+H]+');
    // (EI however it is written: HREIMS, or spelled out; HRESIMS is electrospray)
    for (const ion of ['HREIMS', 'electron ionization', 'Electron impact, 70 eV', 'electron-ionisation']) expect(defaultAdduct(ion), ion).toBe('[M]+•');
    expect(defaultAdduct('HRESIMS')).toBe('[M+H]+');
    expect(defaultAdduct('electron ionization, negative ion')).toBe('[M]−•');
    expect(hrmsAdduct({ ionization: 'EI', adduct: '' })).toBe('[M]+•');
    // (one typed is always kept)
    expect(hrmsAdduct({ ionization: 'EI', adduct: '[M+H]+' })).toBe('[M+H]+');
  });

  it('Import SI reads a negative EI result with no adduct and no charge printed as the page reads it, [M]−•', () => {
    const para = (t: string) => Rd.newPara([{ text: t }] as never, {} as never);
    const hrms = (t: string) => (I.parseCompound('1', 'methyl benzoate', [para(t)]).values as Record<string, Record<string, string>>).hrms;
    // (calcd: methyl benzoate's M, C8H8O2, 136.05243 (NIST masses, top of the file) plus an electron, 0.00055 (CODATA),
    // for [M]−•, and less one for [M]+•; the found values are made up)
    for (const ion of ['EI, negative ion', 'EI−']) {
      const got = hrms(`HRMS (${ion}) calcd for C8H8O2 136.0530, found 136.0527.`);
      expect(got.adduct, ion).toBe('[M]−•');
      expect(got.adduct, ion).toBe(defaultAdduct(got.ionization));
    }
    // (and EI spelled out as the page reads it)
    expect(hrms('HRMS (electron ionization) calcd for C8H8O2 136.0519, found 136.0517.').adduct).toBe('[M]+•');
  });

  /* eslint-disable @typescript-eslint/no-explicit-any */
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

  it('prints and checks an EI item as [M]+•, not [M+H]+', async () => {
    const [p, s] = await project();
    const c = await p.addCompound(s.id, undefined, 'methyl benzoate');
    // methyl benzoate, PubChem CID 7150
    await p.setStructure(c, RDKit.get_mol('COC(=O)c1ccccc1').get_molblock());
    // (found: the [M]+• m/z 136.0519 worked out at the top of the file)
    await p.setValue(c, 'hrms', { ionization: 'EI', adduct: '', found: '136.0519' });
    const facts = molFacts(RDKit, await p.readStructure(c));
    const text = hrmsSentence(p, c, facts).map((r) => r.text).join('');
    expect(text).toContain('136.0519');      // [M]+• of C8H8O2 (NIST masses, top of the file)
    expect(text).not.toContain('137.0597');  // [M+H]+ of C8H8O2 (NIST masses, top of the file)
    expect(printedIonLabel(p.settings, facts, { ionization: 'EI', adduct: '' })).toBe('[M]+•');
    const [r, problem] = compoundHrms(p, c, facts);
    expect(problem).toBe('');
    expect(Math.abs(r!.ppm!)).toBeLessThan(1);
  });

  it('a new item typed by hand, its ionization set to EI, prints [M]+•; an adduct typed is kept', async () => {
    const [p, s] = await project();
    const c = await p.addCompound(s.id, undefined, 'methyl benzoate');
    // methyl benzoate, PubChem CID 7150
    await p.setStructure(c, RDKit.get_mol('COC(=O)c1ccccc1').get_molblock());
    if (!('hrms' in valuesOf(c))) await p.addField(c, { key: 'hrms' });
    // (as the page's boxes do: the ionization and the found m/z typed, the adduct box left as it came)
    await p.setPart(c, 'hrms', 'ionization', 'EI');
    await p.setPart(c, 'hrms', 'found', '136.0519');
    const facts = molFacts(RDKit, await p.readStructure(c));
    const text = () => hrmsSentence(p, c, facts).map((r) => r.text).join('');
    expect(text()).toContain('136.0519');      // [M]+• of C8H8O2 (NIST masses, top of the file)
    expect(text()).not.toContain('137.0597');  // [M+H]+ of C8H8O2 (NIST masses, top of the file)
    expect(compoundHrms(p, c, facts)[1]).toBe('');
    // (one typed by hand wins over the ionization's)
    await p.setPart(c, 'hrms', 'adduct', '[M+H]+');
    expect(compoundHrms(p, c, facts)[1]).not.toBe('');
  });
});
